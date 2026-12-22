import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';
import { isAppendOnly, isSynced } from '@dawlance/shared';

export interface IncomingRow {
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
}

export class SyncApplier {
  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
  ) {}

  apply(rows: IncomingRow[]): { applied: number; skipped: number } {
    let applied = 0;
    let skipped = 0;

    const applyAll = this.db.transaction(() => {
      this.db.pragma('defer_foreign_keys = ON');

      for (const row of rows) {
        try {
          if (!isSynced(row.tableName)) {
            skipped++;
            continue;
          }
          this.applyOne(row);
          applied++;
        } catch (err) {
          this.logger.warn(`Skipping malformed row ${row.tableName}/${row.recordId}: ${(err as Error).message}`);
          skipped++;
        }
      }
    });

    applyAll();
    return { applied, skipped };
  }

  private applyOne(row: IncomingRow): void {
    const cols = Object.keys(row.payload);
    const vals = Object.values(row.payload);

    if (cols.length === 0) throw new Error('Empty payload');

    if (isAppendOnly(row.tableName)) {
      const placeholders = cols.map(() => '?').join(', ');
      const colNames = cols.join(', ');
      this.db.prepare(
        `INSERT OR IGNORE INTO ${row.tableName} (${colNames}) VALUES (${placeholders})`,
      ).run(...vals);
    } else {
      const placeholders = cols.map(() => '?').join(', ');
      const colNames = cols.join(', ');
      const updateCols = cols.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ');

      if (updateCols) {
        this.db.prepare(
          `INSERT INTO ${row.tableName} (${colNames}) VALUES (${placeholders})
           ON CONFLICT(id) DO UPDATE SET ${updateCols}`,
        ).run(...vals);
      } else {
        this.db.prepare(
          `INSERT OR IGNORE INTO ${row.tableName} (${colNames}) VALUES (${placeholders})`,
        ).run(...vals);
      }
    }
  }
}
