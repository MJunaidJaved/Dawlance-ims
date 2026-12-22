export interface RepossessionRow {
  id: string;
  sale_id: string;
  plan_id: string | null;
  stock_unit_id: string | null;
  repossessed_on: string;
  condition_notes: string | null;
  assessed_value: number;
  total_paid_so_far: number;
  outcome: 'balance_written_off' | 'customer_still_owes' | 'refund_to_customer' | 'settled';
  outcome_amount: number;
  approved_by: string;
  created_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
}
