export interface UserRow {
  readonly id: string;
  readonly full_name: string;
  readonly username: string;
  readonly password_hash: string;
  readonly phone: string | null;
  readonly role_id: string;
  readonly all_branches: number;
  readonly is_active: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}
