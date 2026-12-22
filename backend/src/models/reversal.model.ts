export interface ReversalRow {
  readonly id: string;
  readonly ref_type: 'sale' | 'payment' | 'purchase' | 'stock_movement' | 'balance_adjustment' | 'supplier_payment' | 'sale_return';
  readonly ref_id: string;
  readonly reason: string;
  readonly approved_by: string;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}
