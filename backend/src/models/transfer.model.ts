export interface StockTransferRow {
  readonly id: string;
  readonly transfer_no: string;
  readonly from_branch_id: string;
  readonly to_branch_id: string;
  readonly sent_at: string;
  readonly sent_by: string;
  readonly received_at: string | null;
  readonly received_by: string | null;
  readonly status: 'in_transit' | 'received' | 'cancelled';
  readonly notes: string | null;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}

export interface StockTransferItemRow {
  readonly id: string;
  readonly transfer_id: string;
  readonly product_id: string;
  readonly stock_unit_id: string | null;
  readonly quantity: number;
}
