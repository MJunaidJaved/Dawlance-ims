import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';
import { AuthError, NotFoundError, ValidationError } from '../utils/AppError.js';
import { validateBody } from '../validators/schemas.js';
import { SYNCED_TABLES, isAppendOnly, isSynced, syncTableRank } from './syncTables.js';

/**
 * The cloud side of two-way sync, served by the website API itself (same database, same host), so a shop PC needs only
 * the website address. Same behaviour as cloud/ (the stand-alone sync server): per-row answers, one transaction per batch,
 * parents before children, repeat-safe, stale-edit-safe, and a pull that holds back the last few seconds.
 * The shop PC proves who it is with a per-device token (never a database or Supabase credential).
 */

export type RowStatus = 'ok' | 'duplicate' | 'retry' | 'rejected';
interface BatchRow { seq: number; tableName: string; recordId: string; operation: string; payload: Record<string, unknown> }
interface RowResult { seq: number; status: RowStatus; error?: string }
interface SyncLogRow { server_seq: string | number; table_name: string; record_id: string; device_id: string; operation: string }

const MAX_PUSH_ROWS = 500;
const DEFAULT_PULL_LIMIT = 200;
const MAX_PULL_LIMIT = 500;
/** Changes logged within this window may belong to a transaction that has not committed yet; pulls wait them out. */
const PULL_SAFETY_LAG_SECONDS = 3;
/** Postgres errors that mean "try again later" (a parent row may still be on its way, or the database was busy). */
const RETRYABLE = new Set(['23503', '40001', '40P01', '55P03', '57014', '53300', '08000', '08003', '08006']);

class RowRejected extends Error {}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const bad = (message: string): ValidationError => new ValidationError('BAD_REQUEST', message);

export interface SyncServerDeps {
  readonly pool: Pool;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** Called after a push stored something the website did not write itself, so its read cache looks at Postgres again. */
  readonly onChanged: (branchId: string) => Promise<void>;
}

export function createSyncServer(d: SyncServerDeps) {
  const columnCache = new Map<string, Set<string>>();
  const columnsOf = async (table: string, db: Pick<PoolClient, 'query'>): Promise<Set<string>> => {
    let cols = columnCache.get(table);
    if (!cols) {
      const { rows } = await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table]);
      cols = new Set((rows as Array<{ column_name: string }>).map(r => r.column_name));
      if (cols.size > 0) columnCache.set(table, cols);
    }
    return cols;
  };

  async function applyRow(client: PoolClient, table: string, payload: Record<string, unknown>, receivedAt: string): Promise<'ok' | 'duplicate'> {
    const known = await columnsOf(table, client);
    if (!known.has('id')) throw new RowRejected(`Unknown table ${table}`);
    const entries = Object.entries(payload).filter(([c]) => known.has(c));
    if (known.has('server_received_at')) {
      const i = entries.findIndex(([c]) => c === 'server_received_at');
      if (i >= 0) entries[i] = ['server_received_at', receivedAt]; else entries.push(['server_received_at', receivedAt]);
    }
    if (!entries.some(([c]) => c === 'id')) throw new RowRejected('Record has no id');
    const cols = entries.map(([c]) => `"${c}"`).join(', ');
    const marks = entries.map((_, i) => `$${i + 1}`).join(', ');
    const vals = entries.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    const t = `"${table}"`;
    if (isAppendOnly(table)) {
      const r = await client.query(`INSERT INTO ${t} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO NOTHING`, vals);
      return (r.rowCount ?? 0) > 0 ? 'ok' : 'duplicate';
    }
    const sets = entries.filter(([c]) => c !== 'id').map(([c]) => `"${c}" = EXCLUDED."${c}"`).join(', ');
    const guard = known.has('updated_at') && entries.some(([c]) => c === 'updated_at') ? ` WHERE EXCLUDED."updated_at" > ${t}."updated_at"` : '';
    const r = await client.query(
      sets ? `INSERT INTO ${t} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO UPDATE SET ${sets}${guard}` : `INSERT INTO ${t} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO NOTHING`, vals);
    return (r.rowCount ?? 0) > 0 ? 'ok' : 'duplicate';
  }

  const classify = (seq: number, err: unknown): RowResult => {
    const message = (err as Error).message;
    if (err instanceof RowRejected) return { seq, status: 'rejected', error: message };
    const code = (err as { code?: string }).code;
    if (code && RETRYABLE.has(code)) return { seq, status: 'retry', error: message };
    if (code && /^(22|23|42)/.test(code)) return { seq, status: 'rejected', error: message };
    return { seq, status: 'retry', error: message };
  };

  async function applyBatch(batch: BatchRow[], deviceId: string): Promise<{ results: RowResult[]; applied: number }> {
    const ordered = [...batch].sort((a, b) => syncTableRank(a.tableName) - syncTableRank(b.tableName));
    const results = new Map<number, RowResult>();
    let stored = 0;
    const receivedAt = d.clock.nowIso();
    const client = await d.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.device_id', $1, true)`, [deviceId]); // so the change log does not echo it back
      for (const row of ordered) {
        if (!isSynced(row.tableName)) { results.set(row.seq, { seq: row.seq, status: 'rejected', error: `Table ${row.tableName} is not synced` }); continue; }
        await client.query('SAVEPOINT row_sp');
        try {
          const status = await applyRow(client, row.tableName, row.payload, receivedAt);
          await client.query('RELEASE SAVEPOINT row_sp');
          results.set(row.seq, { seq: row.seq, status });
          if (status === 'ok') stored += 1;
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT row_sp');
          results.set(row.seq, classify(row.seq, err));
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      return { results: batch.map(r => ({ seq: r.seq, status: 'retry' as const, error: `The cloud could not save this batch: ${(err as Error).message}` })), applied: 0 };
    } finally {
      client.release();
    }
    return { results: batch.map(r => results.get(r.seq) ?? { seq: r.seq, status: 'retry' as const }), applied: stored };
  }

  async function changesSince(cursor: string, deviceId: string, limit: number) {
    const { rows: log } = await d.pool.query(
      `SELECT * FROM sync_log
       WHERE server_seq > $1 AND device_id <> $2
         AND received_at <= to_char((clock_timestamp() - make_interval(secs => $4)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       ORDER BY server_seq LIMIT $3`, [cursor, deviceId, limit, PULL_SAFETY_LAG_SECONDS]);
    const idsByTable = new Map<string, Set<string>>();
    for (const l of log as SyncLogRow[]) {
      if (!idsByTable.has(l.table_name)) idsByTable.set(l.table_name, new Set());
      idsByTable.get(l.table_name)!.add(l.record_id);
    }
    const data = new Map<string, Record<string, unknown>>();
    for (const [table, ids] of idsByTable) {
      if (!isSynced(table) || !(await columnsOf(table, d.pool)).has('id')) continue;
      const { rows } = await d.pool.query(`SELECT * FROM "${table}" WHERE id = ANY($1::text[])`, [[...ids]]);
      for (const row of rows as Array<Record<string, unknown>>) data.set(`${table}:${String(row['id'])}`, row);
    }
    const last = new Map<string, number>();
    (log as SyncLogRow[]).forEach((l, i) => last.set(`${l.table_name}:${l.record_id}`, i));
    const out: Array<{ tableName: string; recordId: string; operation: string; payload: Record<string, unknown>; serverSeq: number }> = [];
    (log as SyncLogRow[]).forEach((l, i) => {
      const key = `${l.table_name}:${l.record_id}`; const payload = data.get(key);
      if (last.get(key) !== i || !payload) return;
      out.push({ tableName: l.table_name, recordId: l.record_id, operation: l.operation, payload, serverSeq: Number(l.server_seq) });
    });
    const lastLog = (log as SyncLogRow[])[log.length - 1];
    return { rows: out, nextCursor: lastLog ? String(lastLog.server_seq) : cursor, hasMore: log.length === limit };
  }

  /** One row per synced table: how many records and a fingerprint of which ones (and which version of each). */
  async function summary(): Promise<Array<{ table: string; count: number; digest: string }>> {
    const out: Array<{ table: string; count: number; digest: string }> = [];
    for (const table of SYNCED_TABLES) {
      const cols = await columnsOf(table, d.pool);
      if (!cols.has('id')) continue;
      const stamp = cols.has('updated_at') ? `id || '|' || COALESCE(updated_at, '')` : 'id';
      const { rows } = await d.pool.query(`SELECT COUNT(*)::int AS n, COALESCE(md5(string_agg(${stamp}, ',' ORDER BY id COLLATE "C")), '') AS h FROM "${table}"`);
      out.push({ table, count: Number((rows[0] as { n: number }).n), digest: String((rows[0] as { h: string }).h) });
    }
    return out;
  }

  /** Device-token authentication for the push/pull/summary calls (the PC holds no database or Supabase credential). */
  const deviceAuth = asyncRoute(async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.headers['x-device-token'];
    if (typeof token !== 'string' || token.length < 20) throw new AuthError('UNAUTHENTICATED', 'Device token required');
    const { rows } = await d.pool.query(
      `SELECT c.device_id, c.revoked_at, dv.status, dv.branch_id FROM device_credentials c JOIN devices dv ON dv.id = c.device_id WHERE c.token_hash = $1`, [sha256(token)]);
    const row = rows[0] as { device_id: string; revoked_at: string | null; status: string; branch_id: string } | undefined;
    if (!row || row.revoked_at || row.status === 'revoked') throw new AuthError('DEVICE_REJECTED', 'This device is not registered or has been revoked');
    (req as Request & { syncDevice?: { id: string; branchId: string } }).syncDevice = { id: row.device_id, branchId: row.branch_id };
    next();
  });
  const deviceOf = (req: Request) => (req as Request & { syncDevice: { id: string; branchId: string } }).syncDevice;

  /** push / pull / summary: authenticated by device token. Mount BEFORE the website's own login check. */
  const deviceRoutes = (): Router => {
    const r = Router();
    r.post('/push', deviceAuth, asyncRoute(async (req, res) => {
      const batch = (req.body as { batch?: unknown } | undefined)?.batch;
      if (!Array.isArray(batch) || batch.length === 0 || batch.length > MAX_PUSH_ROWS) throw bad(`batch must hold 1 to ${MAX_PUSH_ROWS} rows`);
      const seen = new Set<number>();
      const rows: BatchRow[] = batch.map((raw: unknown) => {
        const row = raw as Partial<BatchRow> | null; const payload = row?.payload;
        if (!row || !Number.isInteger(row.seq) || typeof row.tableName !== 'string' || typeof row.recordId !== 'string'
          || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload as { id?: unknown }).id !== row.recordId) {
          throw bad('every row needs seq, tableName, recordId and a payload whose id equals recordId');
        }
        if (seen.has(row.seq!)) throw bad('duplicate seq in batch');
        seen.add(row.seq!);
        return { seq: row.seq!, tableName: row.tableName, recordId: row.recordId, operation: String(row.operation ?? 'update'), payload: payload as Record<string, unknown> };
      });
      const out = await applyBatch(rows, deviceOf(req).id);
      if (out.applied > 0) await d.onChanged(deviceOf(req).branchId);
      res.json({ data: { results: out.results, applied: out.applied } });
    }));
    r.get('/pull', deviceAuth, asyncRoute(async (req, res) => {
      const cursor = typeof req.query['cursor'] === 'string' ? req.query['cursor'] : '0';
      if (!/^\d{1,18}$/.test(cursor)) throw bad('cursor must be a number');
      const asked = Number.parseInt(String(req.query['limit'] ?? ''), 10);
      const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_PULL_LIMIT) : DEFAULT_PULL_LIMIT;
      res.json({ data: await changesSince(cursor, deviceOf(req).id, limit) });
    }));
    r.get('/summary', deviceAuth, asyncRoute(async (_req, res) => { res.json({ data: await summary() }); }));
    return r;
  };

  const registerSchema = z.object({ name: z.string().trim().min(1).max(100).optional() });

  /** Adds a shop PC to the cloud (signed-in owner only) and hands back its token, shown once. Mount AFTER the login check. */
  const adminRoutes = (guard: PermissionGuard): Router => {
    const r = Router();
    r.post('/register-device', guard.require('device.manage'), asyncRoute(async (req, res) => {
      const body = validateBody(registerSchema, req.body ?? {});
      const actor = req.actor!;
      const token = randomBytes(32).toString('hex');
      const now = d.clock.nowIso();
      const client = await d.pool.connect();
      try {
        await client.query('BEGIN');
        const br = (await client.query(`SELECT id FROM branches WHERE is_active = 1 ORDER BY created_at LIMIT 1`)).rows[0] as { id: string } | undefined;
        if (!br) throw new NotFoundError('Branch', 'active');
        // serialise concurrent registrations so two PCs never take the same code
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('register-device'))`);
        const codes = (await client.query(`SELECT code FROM devices WHERE branch_id = $1`, [br.id])).rows as Array<{ code: string }>;
        const next = codes.reduce((m, c) => Math.max(m, Number(/^PC(\d+)$/.exec(c.code)?.[1] ?? 0)), 0) + 1;
        const id = d.ids.next();
        const code = `PC${next}`;
        await client.query(
          `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, registered_by, created_at, updated_at) VALUES ($1, $2, $3, $4, 'active', 72, $5, $6, $6)`,
          [id, br.id, code, body.name ?? `Shop PC ${next}`, actor.userId, now]);
        await client.query(`INSERT INTO device_credentials (device_id, token_hash, created_at) VALUES ($1, $2, $3)`, [id, sha256(token), now]);
        await client.query(
          `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES ($1, 'devices', $2, 'insert', $3, $4, $5, $6)`,
          [d.ids.next(), id, JSON.stringify({ code, registered_by: actor.userId }), actor.userId, actor.deviceId, now]);
        const device = (await client.query(`SELECT * FROM devices WHERE id = $1`, [id])).rows[0];
        await client.query('COMMIT');
        res.status(201).json({ data: { deviceId: id, deviceCode: code, branchId: br.id, token, device } });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }));
    return r;
  };

  return { deviceRoutes, adminRoutes, applyBatch, changesSince, summary };
}
