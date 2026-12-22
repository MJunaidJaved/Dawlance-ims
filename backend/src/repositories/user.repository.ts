import { BaseRepository } from './base.repository.js';
import type { UserRow } from '../models/user.model.js';

export class UserRepository extends BaseRepository<UserRow> {
  protected readonly table = 'users';

  findByUsername(username: string): UserRow | undefined {
    return this.stmt(
      'SELECT * FROM users WHERE username = ? AND deleted_at IS NULL',
    ).get(username) as UserRow | undefined;
  }

  findActiveById(id: string): UserRow | undefined {
    return this.stmt(
      'SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL',
    ).get(id) as UserRow | undefined;
  }

  findAll(): UserRow[] {
    return this.stmt(
      'SELECT * FROM users WHERE deleted_at IS NULL ORDER BY full_name',
    ).all() as UserRow[];
  }

  insert(row: UserRow): void {
    this.stmt(
      `INSERT INTO users (id, full_name, username, password_hash, phone, role_id,
       all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.full_name, row.username, row.password_hash, row.phone,
      row.role_id, row.all_branches, row.is_active, row.created_at, row.updated_at,
    );
  }

  insertBranch(userId: string, branchId: string): void {
    this.stmt(
      'INSERT OR IGNORE INTO user_branches (user_id, branch_id) VALUES (?, ?)',
    ).run(userId, branchId);
  }

  deleteBranches(userId: string): void {
    this.stmt('DELETE FROM user_branches WHERE user_id = ?').run(userId);
  }

  findBranchIds(userId: string): string[] {
    const rows = this.stmt(
      'SELECT branch_id FROM user_branches WHERE user_id = ?',
    ).all(userId) as Array<{ branch_id: string }>;
    return rows.map((r) => r.branch_id);
  }
}
