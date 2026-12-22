export interface DeviceRow {
  readonly id: string;
  readonly branch_id: string;
  readonly code: string;
  readonly name: string;
  readonly status: 'active' | 'revoked';
  readonly max_offline_hours: number;
  readonly last_sync_at: string | null;
  readonly registered_by: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}
