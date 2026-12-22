import type { DbDriver } from '../db/driver.js';
import type { AuditLogRow } from '../models/audit.model.js';

/** Dual-driver counterpart of AuditRepository, used only by the pilot slice. */
export class AsyncAuditRepository {
  constructor(private readonly driver: DbDriver) {}

  async insert(row: AuditLogRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `INSERT INTO audit_log (id, table_name, record_id, action, old_values, new_values, user_id, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.table_name, row.record_id, row.action,
        row.old_values, row.new_values, row.user_id, row.device_id, row.created_at,
      ],
    );
  }
}
