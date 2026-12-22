import type { Db } from '../db/connection.js';
import type { Clock } from '../utils/dates.js';
import { isSynced, isAppendOnly } from '@dawlance/shared';

export class OutboxWriter {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  enqueue(tableName: string, recordId: string, payload: Record<string, unknown>): void {
    if (!isSynced(tableName)) return;
    const operation = isAppendOnly(tableName) ? 'insert' : 'update';
    this.db.prepare(
      `INSERT INTO sync_outbox (table_name, record_id, operation, payload, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(tableName, recordId, operation, JSON.stringify(payload), this.clock.nowIso());
  }
}
