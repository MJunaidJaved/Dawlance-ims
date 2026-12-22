export interface SaleRow {
  readonly id: string;
  readonly sale_no: string;
  readonly branch_id: string;
  readonly customer_id: string | null;
  readonly sale_type: 'cash' | 'credit' | 'installment' | 'bank_installment';
  readonly sale_date: string;
  readonly salesperson_id: string;
  readonly subtotal_cash_price: number;
  readonly discount_amount: number;
  readonly discount_approved_by: string | null;
  readonly markup_amount: number;
  readonly total_payable: number;
  readonly bank_name: string | null;
  readonly bank_fee_amount: number;
  readonly plan_template_id: string | null;
  readonly is_opening_balance: number;
  readonly import_batch_id: string | null;
  readonly notes: string | null;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}

export interface SaleItemRow {
  readonly id: string;
  readonly sale_id: string;
  readonly product_id: string;
  readonly stock_unit_id: string | null;
  readonly quantity: number;
  readonly unit_cash_price: number;
  readonly unit_sale_price: number;
  readonly unit_cost: number;
  readonly line_discount: number;
  readonly line_total: number;
}

export interface SaleGuarantorRow {
  readonly sale_id: string;
  readonly guarantor_id: string;
  readonly relation: string | null;
}
