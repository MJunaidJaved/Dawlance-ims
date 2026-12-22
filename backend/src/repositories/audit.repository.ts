import type { Db } from '../db/connection.js';
import type { AuditLogRow } from '../models/audit.model.js';
import type { Statement } from 'better-sqlite3';

export class AuditRepository {
  private insertStmt: Statement | undefined;

  constructor(private readonly db: Db) {}

  insert(row: AuditLogRow): void {
    if (!this.insertStmt) {
      this.insertStmt = this.db.prepare(
        `INSERT INTO audit_log (id, table_name, record_id, action, old_values, new_values, user_id, device_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
    }
    this.insertStmt.run(
      row.id, row.table_name, row.record_id, row.action,
      row.old_values, row.new_values, row.user_id, row.device_id, row.created_at,
    );
  }

  findByRecord(tableName: string, recordId: string): AuditLogRow[] {
    const stmt = this.db.prepare(
      'SELECT * FROM audit_log WHERE table_name = ? AND record_id = ? ORDER BY created_at',
    );
    return stmt.all(tableName, recordId) as AuditLogRow[];
  }
}
