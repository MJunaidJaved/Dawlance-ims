export interface BalanceAdjustmentRow {
  id: string;
  customer_id: string;
  sale_id: string | null;
  plan_id: string | null;
  adjustment_type: 'late_fee_waiver' | 'discount' | 'early_settlement_discount' | 'write_off' | 'manual_charge' | 'opening_balance';
  amount: number;
  reason: string;
  approved_by: string;
  created_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
}
