export interface RoleRow {
  readonly id: string;
  readonly name: string;
  readonly permissions: string;
  readonly is_system: number;
  readonly created_at: string;
  readonly updated_at: string;
}
