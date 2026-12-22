export type AuditAction = 'insert' | 'update' | 'soft_delete' | 'login' | 'logout' | 'setting_change' | 'export';

export interface AuditLogRow {
  readonly id: string;
  readonly table_name: string;
  readonly record_id: string;
  readonly action: AuditAction;
  readonly old_values: string | null;
  readonly new_values: string | null;
  readonly user_id: string | null;
  readonly device_id: string | null;
  readonly created_at: string;
  readonly server_received_at: string | null;
}
