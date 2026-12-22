export type ScopeType = 'company' | 'branch' | 'category' | 'product';

export interface SettingRow {
  readonly id: string;
  readonly scope_type: ScopeType;
  readonly scope_id: string | null;
  readonly key: string;
  readonly value: string;
  readonly updated_by: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}
