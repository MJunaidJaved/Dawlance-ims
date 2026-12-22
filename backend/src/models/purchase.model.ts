export interface PurchaseRow {
  readonly id: string;
  readonly purchase_no: string;
  readonly supplier_id: string;
  readonly branch_id: string;
  readonly supplier_invoice_no: string | null;
  readonly purchase_date: string;
  readonly total_amount: number;
  readonly notes: string | null;
  readonly import_batch_id: string | null;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}

export interface PurchaseItemRow {
  readonly id: string;
  readonly purchase_id: string;
  readonly product_id: string;
  readonly quantity: number;
  readonly unit_cost: number;
  readonly line_total: number;
}
