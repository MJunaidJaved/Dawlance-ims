export interface PaymentRow {
  readonly id: string;
  readonly receipt_no: string;
  readonly branch_id: string;
  readonly customer_id: string | null;
  readonly sale_id: string | null;
  readonly plan_id: string | null;
  readonly purpose: 'cash_sale' | 'advance' | 'installment' | 'credit' | 'late_fee' | 'early_settlement' | 'bank_installment_settlement';
  readonly method: 'cash' | 'bank' | 'jazzcash' | 'easypaisa' | 'bank_card';
  readonly amount: number;
  readonly payment_account_id: string | null;
  readonly transaction_ref: string | null;
  readonly payer_name: string | null;
  readonly payer_number: string | null;
  readonly needs_verification: number;
  readonly received_by: string;
  readonly collected_by: string | null;
  readonly received_at: string;
  readonly notes: string | null;
  readonly is_opening_balance: number;
  readonly import_batch_id: string | null;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
  /** Cash handed over by the customer (null for older rows). `tendered_amount - amount = change_amount`. */
  readonly tendered_amount: number | null;
  readonly change_amount: number;
}
