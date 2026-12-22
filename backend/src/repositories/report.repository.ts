import type { Db } from '../db/connection.js';

export interface SalesReportRow {
  id: string; sale_no: string; sale_type: string; sale_date: string;
  total_payable: number; customer_name: string | null; amount_paid: number; balance: number;
}

export class ReportRepository {
  constructor(private readonly db: Db) {}

  customerBalances(): Array<{ customer_id: string; full_name: string; balance: number }> {
    return this.db.prepare(
      `SELECT c.id AS customer_id, c.full_name, COALESCE(b.balance, 0) AS balance
       FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id
       WHERE c.deleted_at IS NULL
       ORDER BY c.full_name`,
    ).all() as Array<{ customer_id: string; full_name: string; balance: number }>;
  }

  salesReport(branchId: string, from: string, to: string): SalesReportRow[] {
    return this.db.prepare(
      `SELECT
        s.id, s.sale_no, s.sale_type, s.sale_date, s.total_payable,
        c.full_name AS customer_name,
        COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS amount_paid,
        s.total_payable - COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS balance
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.branch_id = ? AND s.sale_date BETWEEN ? AND ?
       ORDER BY s.sale_date DESC, s.created_at DESC`,
    ).all(branchId, from, to) as SalesReportRow[];
  }

  stockOnHand(branchId: string): Array<{ product_id: string; model_code: string; name: string; qty_on_hand: number }> {
    return this.db.prepare(
      `SELECT p.id AS product_id, p.model_code, p.name, COALESCE(s.qty_on_hand, 0) AS qty_on_hand
       FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       WHERE p.is_active = 1
       ORDER BY p.name`,
    ).all(branchId) as Array<{ product_id: string; model_code: string; name: string; qty_on_hand: number }>;
  }
}
