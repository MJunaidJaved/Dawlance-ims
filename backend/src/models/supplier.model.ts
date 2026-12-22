export interface SupplierRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly address: string | null;
  readonly opening_balance: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}
