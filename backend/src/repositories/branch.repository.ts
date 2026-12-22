import { BaseRepository } from './base.repository.js';
import type { BranchRow } from '../models/branch.model.js';

export class BranchRepository extends BaseRepository<BranchRow> {
  protected readonly table = 'branches';

  findAll(): BranchRow[] {
    return this.stmt(
      'SELECT * FROM branches WHERE deleted_at IS NULL ORDER BY code',
    ).all() as BranchRow[];
  }

  insert(row: BranchRow): void {
    this.stmt(
      `INSERT INTO branches (id, code, name, phone, address, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(row.id, row.code, row.name, row.phone, row.address, row.is_active, row.created_at, row.updated_at);
  }

  update(row: BranchRow): void {
    this.stmt(
      `UPDATE branches SET code = ?, name = ?, phone = ?, address = ?, is_active = ?, updated_at = ? WHERE id = ?`,
    ).run(row.code, row.name, row.phone, row.address, row.is_active, row.updated_at, row.id);
  }
}
