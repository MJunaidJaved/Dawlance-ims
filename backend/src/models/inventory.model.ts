export type StockUnitStatus = 'in_stock' | 'sold' | 'in_transit' | 'returned_to_supplier' | 'damaged' | 'repossessed';

export interface StockUnitRow {
  readonly id: string;
  readonly product_id: string;
  readonly serial_no: string;
  readonly purchase_item_id: string | null;
  readonly unit_cost: number;
  readonly current_branch_id: string | null;
  readonly status: StockUnitStatus;
  readonly created_at: string;
  readonly updated_at: string;
}

export type MovementType =
  | 'opening' | 'purchase' | 'sale' | 'sale_return'
  | 'transfer_out' | 'transfer_in' | 'repossession'
  | 'damage' | 'adjustment' | 'return_to_supplier' | 'reversal';

export interface StockMovementRow {
  readonly id: string;
  readonly branch_id: string;
  readonly product_id: string;
  readonly stock_unit_id: string | null;
  readonly qty_change: number;
  readonly movement_type: MovementType;
  readonly ref_type: string | null;
  readonly ref_id: string | null;
  readonly unit_cost: number | null;
  readonly reason: string | null;
  readonly approved_by: string | null;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}

export interface StockOnHandRow {
  readonly branch_id: string;
  readonly product_id: string;
  readonly qty_on_hand: number;
}
