import { BaseRepository } from './base.repository.js';
import type { SettingRow, ScopeType } from '../models/setting.model.js';

export class SettingRepository extends BaseRepository<SettingRow> {
  protected readonly table = 'settings';

  findByKey(key: string): SettingRow[] {
    return this.stmt(
      'SELECT * FROM settings WHERE key = ? ORDER BY scope_type',
    ).all(key) as SettingRow[];
  }

  findByScope(scopeType: ScopeType, scopeId: string | null): SettingRow[] {
    if (scopeId === null) {
      return this.stmt(
        'SELECT * FROM settings WHERE scope_type = ? AND scope_id IS NULL',
      ).all(scopeType) as SettingRow[];
    }
    return this.stmt(
      'SELECT * FROM settings WHERE scope_type = ? AND scope_id = ?',
    ).all(scopeType, scopeId) as SettingRow[];
  }

  findByScopeAndKey(scopeType: ScopeType, scopeId: string | null, key: string): SettingRow | undefined {
    if (scopeId === null) {
      return this.stmt(
        'SELECT * FROM settings WHERE scope_type = ? AND scope_id IS NULL AND key = ?',
      ).get(scopeType, key) as SettingRow | undefined;
    }
    return this.stmt(
      'SELECT * FROM settings WHERE scope_type = ? AND scope_id = ? AND key = ?',
    ).get(scopeType, scopeId, key) as SettingRow | undefined;
  }

  upsert(row: SettingRow): void {
    this.stmt(
      `INSERT INTO settings (id, scope_type, scope_id, key, value, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (scope_type, scope_id, key) DO UPDATE SET
         value = excluded.value,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    ).run(
      row.id, row.scope_type, row.scope_id, row.key, row.value,
      row.updated_by, row.created_at, row.updated_at,
    );
  }
}
