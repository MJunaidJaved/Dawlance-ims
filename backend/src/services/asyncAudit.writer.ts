import type { DbDriver } from '../db/driver.js';
import type { AsyncAuditRepository } from '../repositories/asyncAudit.repository.js';
import type { AuditAction } from '../models/audit.model.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';

export interface AuditEntry {
  readonly tableName: string;
  readonly recordId: string;
  readonly action: AuditAction;
  readonly oldValues?: Record<string, unknown> | undefined;
  readonly newValues?: Record<string, unknown> | undefined;
  readonly userId: string | null;
  readonly deviceId: string | null;
}

/** Dual-driver counterpart of AuditWriter, used only by the pilot slice. */
export class AsyncAuditWriter {
  constructor(
    private readonly repo: AsyncAuditRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  write(entry: AuditEntry, driver?: DbDriver): Promise<void> {
    return this.repo.insert({
      id: this.ids.next(),
      table_name: entry.tableName,
      record_id: entry.recordId,
      action: entry.action,
      old_values: entry.oldValues ? JSON.stringify(entry.oldValues) : null,
      new_values: entry.newValues ? JSON.stringify(entry.newValues) : null,
      user_id: entry.userId,
      device_id: entry.deviceId,
      created_at: this.clock.nowIso(),
      server_received_at: null,
    }, driver);
  }
}
