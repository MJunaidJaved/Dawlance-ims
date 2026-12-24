export interface Totals { sales_count: number; revenue: number; discount: number; cost: number; units: number }
export interface DailyRow extends Totals { date: string }
export interface CollectionRow { method: string; purpose: string; payments_count: number; amount: number }
/** Everything that depends on the chosen period. */
export interface Overview {
  totals: Totals;
  expenses: { entries: number; amount: number };
  collections: CollectionRow[];
}
/** Point-in-time figures that do not depend on a date range. */
export interface Snapshot {
  receivables: { customers_owing: number; outstanding: number };
  pending: { pending_count: number; pending_amount: number };
  overdue: { plans_behind: number; overdue_amount: number };
}
export interface TopProduct {
  product_id: string; name: string; model_code: string; category_name: string;
  units: number; revenue: number; cost: number; sales_count: number;
}
export interface CategoryRow { category_id: string; category_name: string; units: number; revenue: number; cost: number }
export interface SaleTypeRow { sale_type: string; sales_count: number; revenue: number }
export interface Breakdown { top_products: TopProduct[]; by_category: CategoryRow[]; by_sale_type: SaleTypeRow[] }
export interface HourRow { hour_key: string; sales_count: number; revenue: number }
export interface DayAmount { date: string; amount: number }
/** `installments_collected` can list the same shop day twice; add them with sumPaisa. */
export interface CollectionsReport {
  by_method: CollectionRow[]; installments_due: DayAmount[]; installments_collected: DayAmount[];
}
export interface OverduePlan {
  plan_id: string; sale_id: string; sale_no: string; customer_id: string | null; customer_name: string | null;
  phone: string | null; start_date: string; installments_count: number; total_scheduled: number; total_paid: number;
  due_to_date: number; overdue_amount: number; oldest_unpaid_due: string | null; next_due_date: string | null;
}
export interface CreditCustomer {
  customer_id: string; full_name: string; phone: string | null; balance: number;
  last_payment_date: string | null; first_credit_date: string | null;
}
export interface Receivables {
  as_of: string; summary: { customers_owing: number; outstanding: number };
  customers: CreditCustomer[]; plans: OverduePlan[];
}
export interface StockMovement {
  id: string; created_at: string; movement_type: string; qty_change: number; product_id: string;
  product_name: string; model_code: string; reason: string | null; ref_type: string | null;
  ref_id: string | null; unit_cost: number | null; created_by_name: string | null;
}
export interface StockStatementRow {
  product_id: string; product_name: string; model_code: string; category_name: string;
  opening: number; purchased: number; sold: number; returned: number; transfer_in: number;
  transfer_out: number; damaged: number; adjusted: number; closing: number;
}
export interface SupplierPayable { supplier_id: string; name: string; phone: string | null; opening_balance: number; purchased: number; paid: number }
export interface PendingPayment { id: string; receipt_no: string; method: string; amount: number; received_at: string; transaction_ref: string | null; customer_name: string | null }
export interface ClosingRow {
  id: string; closing_no: string; business_date: string; opening_cash: number; system_cash_in: number;
  system_cash_out: number; counted_cash: number; difference: number; explanation: string | null;
  closed_by_name: string | null; created_at: string;
}
export interface AuditRow { id: string; table_name: string; record_id: string; action: string; user_id: string | null; user_name: string | null; created_at: string }
