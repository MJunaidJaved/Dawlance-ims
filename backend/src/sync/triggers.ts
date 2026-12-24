import { SYNCED_TABLES, isAppendOnly } from '@dawlance/shared';
import type { Db } from '../db/connection.js';

/**
 * Makes "a write is queued for the cloud" impossible to forget: every INSERT (and, for editable tables,
 * UPDATE) on a synced table writes its full row to `sync_outbox` inside the SAME transaction (invariant 11).
 * Rows written by the puller (`sync_control.applying = 1`) are not queued again.
 *
 * Triggers are rebuilt on every start from the live column list, so a new column is picked up automatically.
 * Returns how many tables are covered.
 */
export function installSyncTriggers(db: Db): number {
  let covered = 0;
  for (const table of SYNCED_TABLES) {
    const cols = (db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as Array<{ name: string }>).map(c => c.name);
    if (!cols.includes('id')) continue; // table not present locally
    const payload = `json_object(${cols.map(c => `'${c}', NEW."${c}"`).join(', ')})`;
    const body = (op: 'insert' | 'update'): string =>
      `WHEN (SELECT applying FROM sync_control WHERE id = 1) = 0
       BEGIN
         INSERT INTO sync_outbox (table_name, record_id, operation, payload, created_at)
         VALUES ('${table}', NEW.id, '${op}', ${payload}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
       END`;

    db.exec(`DROP TRIGGER IF EXISTS sync_out_${table}_ins; DROP TRIGGER IF EXISTS sync_out_${table}_upd;`);
    db.exec(`CREATE TRIGGER sync_out_${table}_ins AFTER INSERT ON "${table}" ${body('insert')}`);
    if (!isAppendOnly(table)) {
      db.exec(`CREATE TRIGGER sync_out_${table}_upd AFTER UPDATE ON "${table}" ${body('update')}`);
    }
    covered += 1;
  }
  return covered;
}
