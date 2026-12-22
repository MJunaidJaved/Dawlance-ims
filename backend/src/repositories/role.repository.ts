import { BaseRepository } from './base.repository.js';
import type { RoleRow } from '../models/role.model.js';

export class RoleRepository extends BaseRepository<RoleRow> {
  protected readonly table = 'roles';

  findByName(name: string): RoleRow | undefined {
    return this.stmt('SELECT * FROM roles WHERE name = ?').get(name) as
      | RoleRow
      | undefined;
  }

  findAll(): RoleRow[] {
    return this.stmt('SELECT * FROM roles ORDER BY name').all() as RoleRow[];
  }

  insert(row: RoleRow): void {
    this.stmt(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(row.id, row.name, row.permissions, row.is_system, row.created_at, row.updated_at);
  }

  update(row: RoleRow): void {
    this.stmt(
      `UPDATE roles SET name = ?, permissions = ?, updated_at = ? WHERE id = ?`,
    ).run(row.name, row.permissions, row.updated_at, row.id);
  }
}
