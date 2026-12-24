import { isAppendOnly, isSynced, syncTableRank } from '@dawlance/shared';
import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

export interface IncomingRow {
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
  serverSeq?: number;
}

export interface ApplyOutcome { applied: number; parked: number }

/** Columns that exist locally, per synced table (read once; the schema does not change while running). */
type ColumnMap = Map<string, Set<string>>;

export class SyncApplier {
  private readonly columns: ColumnMap = new Map();

  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
  ) {}

  /**
   * Writes pulled rows and moves the pull cursor in ONE transaction, so a crash can never advance the cursor past
   * rows that were not stored. Rows are applied parents first. A row that cannot be applied yet (its parent has not
   * arrived) is parked and retried next cycle instead of being dropped; the rest of the batch is unaffected.
   */
  apply(rows: IncomingRow[], cursor?: { deviceId: string; value: string }): ApplyOutcome {
    const ordered = [...rows].sort((a, b) => syncTableRank(a.tableName) - syncTableRank(b.tableName) || (a.serverSeq ?? 0) - (b.serverSeq ?? 0));
    const outcome: ApplyOutcome = { applied: 0, parked: 0 };

    this.db.transaction(() => {
      this.setApplying(1);
      try {
        for (const row of ordered) {
          const error = this.tryApply(row);
          if (error === null) outcome.applied += 1;
          else { this.park(row, error); outcome.parked += 1; }
        }
        if (cursor) {
          this.db.prepare(
            `INSERT INTO sync_state (device_id, last_pull_cursor, last_pull_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             ON CONFLICT(device_id) DO UPDATE SET last_pull_cursor = excluded.last_pull_cursor, last_pull_at = excluded.last_pull_at`,
          ).run(cursor.deviceId, cursor.value);
        }
      } finally {
        this.setApplying(0);
      }
    })();
    return outcome;
  }

  /** Try every parked row again; the ones that now fit are applied and removed. */
  retryParked(): ApplyOutcome {
    const parked = this.db.prepare('SELECT id, table_name, record_id, operation, payload FROM sync_parked ORDER BY id').all() as Array<{ id: number; table_name: string; record_id: string; operation: string; payload: string }>;
    const outcome: ApplyOutcome = { applied: 0, parked: 0 };
    if (parked.length === 0) return outcome;
    this.db.transaction(() => {
      this.setApplying(1);
      try {
        for (const p of parked.sort((a, b) => syncTableRank(a.table_name) - syncTableRank(b.table_name))) {
          const row: IncomingRow = { tableName: p.table_name, recordId: p.record_id, operation: p.operation, payload: JSON.parse(p.payload) as Record<string, unknown> };
          const error = this.tryApply(row);
          if (error === null) {
            this.db.prepare('DELETE FROM sync_parked WHERE id = ?').run(p.id);
            outcome.applied += 1;
          } else {
            this.db.prepare('UPDATE sync_parked SET attempts = attempts + 1 WHERE id = ?').run(p.id);
            outcome.parked += 1;
          }
        }
      } finally {
        this.setApplying(0);
      }
    })();
    return outcome;
  }

  private setApplying(v: 0 | 1): void {
    this.db.prepare('UPDATE sync_control SET applying = ? WHERE id = 1').run(v);
  }

  /** Applies one row inside a savepoint, so a failure undoes only this row. Returns null on success, else why not. */
  private tryApply(row: IncomingRow): string | null {
    if (!isSynced(row.tableName)) return null; // not ours to store; nothing to retry
    this.db.exec('SAVEPOINT apply_row');
    try {
      this.applyOne(row);
      this.db.exec('RELEASE apply_row');
      return null;
    } catch (err) {
      this.db.exec('ROLLBACK TO apply_row; RELEASE apply_row');
      this.logger.warn(`Parked ${row.tableName}/${row.recordId}: ${(err as Error).message}`);
      return (err as Error).message;
    }
  }

  private park(row: IncomingRow, error: string): void {
    this.db.prepare(
      `INSERT INTO sync_parked (table_name, record_id, operation, payload, error, parked_at)
       VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(table_name, record_id) DO UPDATE SET payload = excluded.payload, error = excluded.error, attempts = sync_parked.attempts + 1`,
    ).run(row.tableName, row.recordId, row.operation, JSON.stringify(row.payload), error.slice(0, 500));
  }

  private localColumns(table: string): Set<string> {
    let cols = this.columns.get(table);
    if (!cols) {
      cols = new Set((this.db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{ name: string }>).map(c => c.name));
      this.columns.set(table, cols);
    }
    return cols;
  }

  /** Postgres hands back booleans and JSON objects; SQLite stores numbers and text. */
  private static toSqlite(v: unknown): string | number | null {
    if (v === null || v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number' || typeof v === 'string') return v;
    return JSON.stringify(v);
  }

  private applyOne(row: IncomingRow): void {
    const local = this.localColumns(row.tableName);
    if (!local.has('id')) throw new Error(`Table ${row.tableName} does not exist on this PC`);
    // Only columns this PC knows: a newer cloud schema must not break an older PC.
    const cols = Object.keys(row.payload).filter(c => local.has(c));
    if (cols.length === 0 || !cols.includes('id')) throw new Error('Record has no usable columns');
    const vals = cols.map(c => SyncApplier.toSqlite(row.payload[c]));
    const names = cols.map(c => `"${c}"`).join(', ');
    const marks = cols.map(() => '?').join(', ');
    const table = `"${row.tableName}"`;

    if (isAppendOnly(row.tableName)) {
      this.db.prepare(`INSERT OR IGNORE INTO ${table} (${names}) VALUES (${marks})`).run(...vals);
      return;
    }
    const updates = cols.filter(c => c !== 'id').map(c => `"${c}" = excluded."${c}"`).join(', ');
    // Editable record changed on both sides: the newer `updated_at` wins; an older copy never overwrites a newer one.
    const newerOnly = local.has('updated_at') && cols.includes('updated_at') ? ` WHERE excluded."updated_at" > ${table}."updated_at"` : '';
    this.db.prepare(
      updates
        ? `INSERT INTO ${table} (${names}) VALUES (${marks}) ON CONFLICT(id) DO UPDATE SET ${updates}${newerOnly}`
        : `INSERT OR IGNORE INTO ${table} (${names}) VALUES (${marks})`,
    ).run(...vals);
  }
}
