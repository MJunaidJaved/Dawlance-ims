import { createHash } from 'node:crypto';
import { SYNCED_TABLES, isAppendOnly } from '@dawlance/shared';
import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';
import { ConflictError, ValidationError, PermissionError } from '../utils/AppError.js';
import type { PasswordHasher } from '../utils/password.js';
import { SyncApplier, type IncomingRow } from '../sync/applier.js';
import { SyncCredentialsStore, SyncRuntime, apiBase } from '../sync/runtime.js';

/** Business records. If any exist, this PC already has its own history and must not be overwritten by a connect. */
const HISTORY_TABLES = [
  'sales', 'payments', 'customers', 'purchases', 'suppliers', 'expenses', 'stock_movements', 'stock_units',
  'installment_plans', 'sale_returns', 'balance_adjustments', 'supplier_payments', 'day_closings', 'stock_transfers',
] as const;

/** Bookkeeping that belongs to the old identity of this PC and is cleared when it joins the website. */
const LOCAL_BOOKKEEPING = ['sync_outbox', 'sync_parked', 'sync_state', 'sync_conflicts', 'document_sequences'] as const;

const PAGE_SIZE = 500;
const MAX_PAGES = 2000;
const REQUEST_TIMEOUT_MS = 60_000;
const SETTLE_MS = 3_500;

export interface TableCheck { table: string; local: number; cloud: number; match: boolean }
export interface VerifyResult {
  inSync: boolean;
  tables: TableCheck[];
  /** Records this PC still has to send / records received but not storable yet: a mismatch while these are > 0 is normal. */
  waitingToSend: number;
  parked: number;
  checkedAt: string;
}

/** Normalises what the owner typed ("dawlance-ims.vercel.app/", "https://x.app/api") to the site's origin. */
export function normaliseSiteUrl(input: string): string {
  let raw = input.trim();
  if (!raw) throw new ValidationError('BAD_URL', 'Enter the website address');
  if (!/^[a-z]+:\/\//i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try { u = new URL(raw); } catch { throw new ValidationError('BAD_URL', 'That is not a valid website address'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) {
    throw new ValidationError('BAD_URL', 'The website address must start with https://');
  }
  return u.origin;
}

/** Digest of one table; must produce exactly what the website computes in SQL (see syncServer.summary). */
export function tableDigest(db: Db, table: string): { count: number; digest: string } {
  const cols = new Set((db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{ name: string }>).map(c => c.name));
  if (!cols.has('id')) return { count: 0, digest: '' };
  const stamp = cols.has('updated_at') ? `id || '|' || COALESCE(updated_at, '')` : 'id';
  const rows = db.prepare(`SELECT ${stamp} AS s FROM "${table}" ORDER BY id`).all() as Array<{ s: string }>;
  return { count: rows.length, digest: rows.length ? createHash('md5').update(rows.map(r => r.s).join(',')).digest('hex') : '' };
}

/**
 * Joins a brand-new PC to the website: signs in with the owner's website account, registers this PC, replaces its
 * placeholder data with the website's data (the website always wins on a new install), and starts two-way sync.
 */
export class SyncSetupService {
  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
    private readonly store: SyncCredentialsStore,
    private readonly runtime: SyncRuntime,
    private readonly hasher: PasswordHasher,
    /** Saves a restorable copy of this PC's database; called before local data is replaced. */
    private readonly backup: (() => void) | undefined = undefined,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => string = () => new Date().toISOString(),
    /** The website holds back the newest few seconds of changes; wait them out so the first check is complete. */
    private readonly settle: () => Promise<void> = () => new Promise(r => setTimeout(r, SETTLE_MS)),
  ) {}

  status(): { connected: boolean; siteUrl: string | null; deviceId: string | null; connectedAt: string | null; canConnect: boolean } {
    const c = this.store.get();
    return { connected: !!c, siteUrl: c?.siteUrl ?? null, deviceId: c?.deviceId ?? null, connectedAt: c?.connectedAt ?? null, canConnect: !c && this.isPristine() };
  }

  isPristine(): boolean {
    return HISTORY_TABLES.every(t => (this.db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c === 0);
  }

  async connect(input: { siteUrl: string; email: string; password: string; deviceName?: string | undefined; replaceExisting?: boolean }): Promise<{ deviceCode: string; tables: number; rows: number; verify: VerifyResult }> {
    if (this.store.get()) throw new ConflictError('ALREADY_CONNECTED', 'This PC is already connected to the website');
    if (!this.isPristine()) {
      if (!input.replaceExisting) {
        throw new ConflictError('NOT_A_NEW_INSTALL', 'This PC already has its own sales and stock records. Use Settings → Website Sync, confirm with the admin password, and choose to replace this PC’s data with the website’s.');
      }
      if (!this.backup) throw new ConflictError('BACKUP_UNAVAILABLE', 'A safety backup could not be made, so this PC’s data was not replaced');
      this.backup(); // a restorable copy of everything on this PC, before it is overwritten
    }
    const siteUrl = normaliseSiteUrl(input.siteUrl);
    const api = apiBase(siteUrl);

    const login = await this.call(`${api}/auth/login`, { method: 'POST', body: { email: input.email, password: input.password } });
    const jwt = (login as { data?: { token?: string } })?.data?.token;
    if (!jwt) throw new ValidationError('AUTH_FAILED', 'The website did not accept that email and password');

    const reg = await this.call(`${api}/sync/register-device`, { method: 'POST', jwt, body: input.deviceName ? { name: input.deviceName } : {} }) as
      { data?: { deviceId: string; deviceCode: string; token: string; device?: Record<string, unknown> } };
    const device = reg.data;
    if (!device?.deviceId || !device.token) throw new ValidationError('REGISTER_FAILED', 'The website did not register this PC');

    // Download everything first; only replace local data once the whole copy is safely in memory.
    const incoming: IncomingRow[] = [];
    let cursor = '0';
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await this.call(`${api}/sync/pull?cursor=${encodeURIComponent(cursor)}&limit=${PAGE_SIZE}`, { method: 'GET', token: device.token }) as
        { data?: { rows?: IncomingRow[]; nextCursor?: string; hasMore?: boolean } };
      const d = res.data;
      if (!d || !Array.isArray(d.rows) || typeof d.nextCursor !== 'string') throw new ValidationError('PULL_FAILED', 'The website sent an unexpected reply');
      incoming.push(...d.rows);
      cursor = d.nextCursor;
      if (!d.hasMore) break;
    }

    this.replaceLocalData(incoming, device, cursor);
    const creds = { siteUrl, deviceId: device.deviceId, deviceToken: device.token, connectedAt: this.now() };
    this.store.save(creds);
    this.runtime.activate(creds);
    this.logger.info('sync_connected', { siteUrl, deviceCode: device.deviceCode, rows: incoming.length });

    await this.settle();
    await this.runtime.current?.cycle(); // picks up the last seconds (this PC's own registration records)
    const verify = await this.verify();
    return { deviceCode: device.deviceCode, tables: verify.tables.length, rows: incoming.length, verify };
  }

  /** Wipes this PC's placeholder data, stores the website's, saves the pull position — all or nothing. */
  private replaceLocalData(rows: IncomingRow[], device: { deviceId: string; device?: Record<string, unknown> }, cursor: string): void {
    const applier = new SyncApplier(this.db, this.logger);
    const incoming = [...rows];
    // The website holds back the last few seconds of changes, so the row for this very PC may not be in the copy yet.
    if (device.device && !rows.some(r => r.tableName === 'devices' && r.recordId === device.deviceId)) {
      incoming.push({ tableName: 'devices', recordId: device.deviceId, operation: 'insert', payload: device.device });
    }
    this.db.pragma('foreign_keys = OFF'); // children are deleted before parents anyway; this just allows any order of arrival
    try {
      // One transaction: a failure anywhere leaves this PC exactly as it was.
      this.db.transaction(() => {
        this.db.prepare('UPDATE sync_control SET applying = 1 WHERE id = 1').run();
        for (const t of [...SYNCED_TABLES].reverse()) this.db.prepare(`DELETE FROM "${t}"`).run();
        for (const t of LOCAL_BOOKKEEPING) this.db.prepare(`DELETE FROM "${t}"`).run();
        applier.apply(incoming, { deviceId: device.deviceId, value: cursor });
        applier.retryParked();
        this.db.prepare('UPDATE sync_control SET applying = 0 WHERE id = 1').run();
      })();
    } finally {
      this.db.pragma('foreign_keys = ON');
    }
    const bad = this.db.pragma('foreign_key_check') as unknown[];
    if (bad.length > 0) this.logger.warn(`sync_connect_fk_check: ${bad.length} rows point at missing parents`);
  }

  /** Owner-only, and the owner must type their own password again: this can overwrite or re-send everything. */
  private requireOwnerPassword(actor: { userId: string; isOwner: boolean }, password: string): void {
    if (!actor.isOwner) throw new PermissionError('owner');
    const u = this.db.prepare('SELECT password_hash FROM users WHERE id = ? AND is_active = 1').get(actor.userId) as { password_hash: string } | undefined;
    if (!u || !password || !this.hasher.verify(password, u.password_hash)) throw new ValidationError('WRONG_PASSWORD', 'The admin password is not correct');
  }

  /**
   * "Make this PC and the website identical". Connected: re-sends every record this PC holds, downloads every record the
   * website holds (from the very beginning), then compares both. Not connected: joins the website first, optionally
   * replacing this PC's own data (after a backup).
   */
  async fullSync(actor: { userId: string; isOwner: boolean }, input: { password: string; siteUrl?: string | undefined; email?: string | undefined; websitePassword?: string | undefined; replaceExisting?: boolean | undefined }): Promise<VerifyResult & { joined: boolean }> {
    this.requireOwnerPassword(actor, input.password);
    if (!this.store.get()) {
      if (!input.siteUrl || !input.email || !input.websitePassword) throw new ValidationError('WEBSITE_LOGIN_REQUIRED', 'Enter the website address, email and password to connect this PC first');
      const out = await this.connect({ siteUrl: input.siteUrl, email: input.email, password: input.websitePassword, replaceExisting: input.replaceExisting === true });
      return { ...out.verify, joined: true };
    }
    const scheduler = this.runtime.current;
    if (!scheduler) throw new ConflictError('SYNC_NOT_CONFIGURED', 'Sync is not running on this PC');
    this.requeueEverything();
    this.db.prepare('UPDATE sync_state SET last_pull_cursor = ?').run('0'); // re-read the website from the beginning
    await this.settle();
    let lastCursor = '';
    for (let i = 0; i < 60; i += 1) {
      await scheduler.cycle();
      const cursor = (this.db.prepare('SELECT last_pull_cursor AS c FROM sync_state LIMIT 1').get() as { c: string | null } | undefined)?.c ?? '';
      const waiting = (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE status = 'pending'`).get() as { c: number }).c;
      if (waiting === 0 && cursor === lastCursor) break;
      lastCursor = cursor;
    }
    return { ...(await this.verify()), joined: false };
  }

  /** Puts a copy of every local record in the send queue. The website ignores any it already has in the same version. */
  private requeueEverything(): void {
    const now = this.now();
    this.db.transaction(() => {
      for (const table of SYNCED_TABLES) {
        const cols = (this.db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{ name: string }>).map(c => c.name);
        if (!cols.includes('id')) continue;
        const payload = `json_object(${cols.map(c => `'${c}', "${c}"`).join(', ')})`;
        this.db.prepare(
          `INSERT INTO sync_outbox (table_name, record_id, operation, payload, created_at)
           SELECT '${table}', id, '${isAppendOnly(table) ? 'insert' : 'update'}', ${payload}, ? FROM "${table}"
           WHERE id NOT IN (SELECT record_id FROM sync_outbox WHERE table_name = '${table}')`,
        ).run(now);
      }
    })();
  }

  /** Compares every synced table here with the website: record count and a fingerprint of which records and versions. */
  async verify(): Promise<VerifyResult> {
    const c = this.store.get();
    if (!c) throw new ConflictError('SYNC_NOT_CONFIGURED', 'This PC is not connected to the website');
    const res = await this.call(`${apiBase(c.siteUrl)}/sync/summary`, { method: 'GET', token: c.deviceToken }) as
      { data?: Array<{ table: string; count: number; digest: string }> };
    const cloud = new Map((res.data ?? []).map(r => [r.table, r]));
    const tables: TableCheck[] = [];
    for (const table of SYNCED_TABLES) {
      const remote = cloud.get(table);
      if (!remote) continue;
      const local = tableDigest(this.db, table);
      tables.push({ table, local: local.count, cloud: remote.count, match: local.count === remote.count && local.digest === remote.digest });
    }
    const waitingToSend = (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox`).get() as { c: number }).c;
    const parked = (this.db.prepare('SELECT COUNT(*) AS c FROM sync_parked').get() as { c: number }).c;
    return { inSync: tables.length > 0 && tables.every(t => t.match), tables, waitingToSend, parked, checkedAt: this.now() };
  }

  private async call(url: string, o: { method: 'GET' | 'POST'; body?: unknown; jwt?: string; token?: string }): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: o.method,
        headers: {
          ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(o.jwt ? { Authorization: `Bearer ${o.jwt}` } : {}),
          ...(o.token ? { 'X-Device-Token': o.token } : {}),
        },
        ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ConflictError('WEBSITE_UNREACHABLE', `Could not reach the website: ${(err as Error).message}. Check the internet connection and the address.`);
    }
    const json = await res.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    if (!res.ok) {
      const message = json?.error?.message ?? `The website answered ${res.status}`;
      if (res.status === 401 || res.status === 403) throw new ValidationError('AUTH_FAILED', message); // not 401: that would sign the local user out
      throw new ConflictError(json?.error?.code ?? 'WEBSITE_ERROR', message);
    }
    return json;
  }
}
