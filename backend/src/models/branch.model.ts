export interface BranchRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly phone: string | null;
  readonly address: string | null;
  readonly is_active: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}
