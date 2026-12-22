import { BaseRepository } from './base.repository.js';
import type { DeviceRow } from '../models/device.model.js';

export class DeviceRepository extends BaseRepository<DeviceRow> {
  protected readonly table = 'devices';

  findByBranchAndCode(branchId: string, code: string): DeviceRow | undefined {
    return this.stmt(
      'SELECT * FROM devices WHERE branch_id = ? AND code = ?',
    ).get(branchId, code) as DeviceRow | undefined;
  }

  findAllByBranch(branchId: string): DeviceRow[] {
    return this.stmt(
      'SELECT * FROM devices WHERE branch_id = ? ORDER BY code',
    ).all(branchId) as DeviceRow[];
  }

  insert(row: DeviceRow): void {
    this.stmt(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours,
       last_sync_at, registered_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.branch_id, row.code, row.name, row.status,
      row.max_offline_hours, row.last_sync_at, row.registered_by,
      row.created_at, row.updated_at,
    );
  }

  findFirst(): DeviceRow | undefined {
    return this.stmt('SELECT * FROM devices WHERE status = ? LIMIT 1').get('active') as DeviceRow | undefined;
  }

  updateStatus(id: string, status: 'active' | 'revoked', updatedAt: string): void {
    this.stmt(
      'UPDATE devices SET status = ?, updated_at = ? WHERE id = ?',
    ).run(status, updatedAt, id);
  }
}
