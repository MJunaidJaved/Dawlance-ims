import type { PoolClient } from 'pg';
import type { PgPool } from '../db/pool.js';
import { isAppendOnly } from '@dawlance/shared';

export interface SyncLogRow {
  server_seq: string;
  table_name: string;
  record_id: string;
  device_id: string;
  operation: string;
  received_at: string;
}

export type ApplyStatus = 'ok' | 'duplicate';

/** Changes logged within this window may still belong to a transaction that has not committed; pulls wait them out. */
const PULL_SAFETY_LAG_SECONDS = 3;

export class SyncRepository {
  /** Columns each synced table really has. Read once per table; a payload is cut down to these, never trusted. */
  private readonly columnCache = new Map<string, Set<string>>();

  constructor(private readonly pool: PgPool) {}

  private async columnsOf(table: string, db: Pick<PoolClient, 'query'>): Promise<Set<string>> {
    let cols = this.columnCache.get(table);
    if (!cols) {
      const { rows } = await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      );
      cols = new Set((rows as Array<{ column_name: string }>).map(r => r.column_name));
      if (cols.size > 0) this.columnCache.set(table, cols);
    }
    return cols;
  }

  /**
   * Stores one pushed row on the caller's transaction. A repeat is harmless: append-only rows are ignored if
   * their ID is already present (conflict on `id` ONLY: a different record that reuses a unique number, such as a
   * sale number, must raise an error so the device is told, not be reported as a harmless duplicate and forgotten), and an editable row is only overwritten by a NEWER `updated_at`, so a delayed old copy never wins.
   * sync_log is written by a database trigger, and only when something actually changed.
   */
  async applyRow(
    client: PoolClient,
    tableName: string,
    payload: Record<string, unknown>,
    receivedAt: string,
  ): Promise<ApplyStatus> {
    const known = await this.columnsOf(tableName, client);
    if (!known.has('id')) throw new RowRejected(`Unknown table ${tableName}`);

    const entries = Object.entries(payload).filter(([c]) => known.has(c));
    if (known.has('server_received_at')) {
      const i = entries.findIndex(([c]) => c === 'server_received_at');
      if (i >= 0) entries[i] = ['server_received_at', receivedAt]; else entries.push(['server_received_at', receivedAt]);
    }
    if (!entries.some(([c]) => c === 'id')) throw new RowRejected('Record has no id');

    const cols = entries.map(([c]) => `"${c}"`).join(', ');
    const marks = entries.map((_, i) => `$${i + 1}`).join(', ');
    const vals = entries.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    const table = `"${tableName}"`;

    if (isAppendOnly(tableName)) {
      const r = await client.query(`INSERT INTO ${table} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO NOTHING`, vals);
      return (r.rowCount ?? 0) > 0 ? 'ok' : 'duplicate';
    }
    const sets = entries.filter(([c]) => c !== 'id').map(([c]) => `"${c}" = EXCLUDED."${c}"`).join(', ');
    const guard = known.has('updated_at') && entries.some(([c]) => c === 'updated_at') ? ` WHERE EXCLUDED."updated_at" > ${table}."updated_at"` : '';
    const r = await client.query(
      sets
        ? `INSERT INTO ${table} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO UPDATE SET ${sets}${guard}`
        : `INSERT INTO ${table} (${cols}) VALUES (${marks}) ON CONFLICT (id) DO NOTHING`,
      vals,
    );
    return (r.rowCount ?? 0) > 0 ? 'ok' : 'duplicate';
  }

  /**
   * Changes other devices must fetch, oldest first. Rows logged in the last few seconds are held back: a
   * transaction that took an earlier sequence number may commit after a later one, and handing out the later
   * number first would make this device skip the earlier change forever.
   */
  async getChangesSince(cursor: string, excludeDeviceId: string, limit: number): Promise<{ log: SyncLogRow[]; data: Map<string, Record<string, unknown>> }> {
    const { rows: log } = await this.pool.query(
      `SELECT * FROM sync_log
       WHERE server_seq > $1 AND device_id <> $2
         AND received_at <= to_char((clock_timestamp() - make_interval(secs => $4)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       ORDER BY server_seq LIMIT $3`,
      [cursor, excludeDeviceId, limit, PULL_SAFETY_LAG_SECONDS],
    );

    // One query per table, not one per change.
    const idsByTable = new Map<string, Set<string>>();
    for (const l of log as SyncLogRow[]) {
      if (!idsByTable.has(l.table_name)) idsByTable.set(l.table_name, new Set());
      idsByTable.get(l.table_name)!.add(l.record_id);
    }
    const data = new Map<string, Record<string, unknown>>();
    for (const [table, ids] of idsByTable) {
      const known = await this.columnsOf(table, this.pool);
      if (!known.has('id')) continue;
      const { rows } = await this.pool.query(`SELECT * FROM "${table}" WHERE id = ANY($1::text[])`, [[...ids]]);
      for (const row of rows as Array<Record<string, unknown>>) data.set(`${table}:${String(row['id'])}`, row);
    }
    return { log: log as SyncLogRow[], data };
  }
}

/** The cloud will never accept this record as sent; retrying will not help. */
export class RowRejected extends Error {}
