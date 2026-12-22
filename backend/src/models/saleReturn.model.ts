export interface SaleReturnRow {
  id: string;
  return_no: string;
  sale_id: string;
  return_date: string;
  reason: string;
  refund_amount: number;
  refund_method: 'cash' | 'bank' | 'jazzcash' | 'easypaisa' | 'adjust_balance' | null;
  approved_by: string;
  created_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
}

export interface SaleReturnItemRow {
  id: string;
  return_id: string;
  sale_item_id: string;
  quantity: number;
  condition: 'good' | 'damaged';
}
