import type { Db } from '../db/connection.js';

export interface DashboardSummary {
  today_sales_count: number;
  today_sales_amount: number;
  outstanding_credit: number;
  active_installments: number;
  low_stock_count: number;
}

export interface TodaySaleRow {
  id: string;
  sale_no: string;
  customer_name: string | null;
  total_payable: number;
  sale_type: string;
  created_at: string;
}

export interface UpcomingDueRow {
  schedule_id: string;
  plan_id: string;
  customer_name: string;
  due_date: string;
  amount_due: number;
  seq_no: number;
}

export interface LowStockRow {
  product_id: string;
  product_name: string;
  model_code: string;
  qty_on_hand: number;
  category_name: string;
}

export class DashboardRepository {
  constructor(private readonly db: Db) {}

  summary(branchId: string): DashboardSummary {
    const today = this.db.prepare(`
      SELECT
        COUNT(*) AS today_sales_count,
        COALESCE(SUM(total_payable), 0) AS today_sales_amount
      FROM sales
      WHERE DATE(sale_date) = DATE('now') AND branch_id = ?
    `).get(branchId) as { today_sales_count: number; today_sales_amount: number };

    const credit = this.db.prepare(`
      SELECT COALESCE(SUM(b.balance), 0) AS outstanding_credit
      FROM v_customer_balance b
      JOIN customers c ON c.id = b.customer_id
      WHERE b.balance > 0 AND c.deleted_at IS NULL
    `).get() as { outstanding_credit: number };

    const installments = this.db.prepare(`
      SELECT COUNT(*) AS active_installments
      FROM installment_plans
      WHERE status = 'active'
    `).get() as { active_installments: number };

    const lowStock = this.db.prepare(`
      SELECT COUNT(*) AS low_stock_count
      FROM v_stock_on_hand
      WHERE branch_id = ? AND qty_on_hand > 0 AND qty_on_hand <= 3
    `).get(branchId) as { low_stock_count: number };

    return {
      today_sales_count: today.today_sales_count,
      today_sales_amount: today.today_sales_amount,
      outstanding_credit: credit.outstanding_credit,
      active_installments: installments.active_installments,
      low_stock_count: lowStock.low_stock_count,
    };
  }

  todaySales(branchId: string, limit = 20): TodaySaleRow[] {
    return this.db.prepare(`
      SELECT s.id, s.sale_no, c.full_name AS customer_name,
             s.total_payable, s.sale_type, s.created_at
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      WHERE DATE(s.sale_date) = DATE('now') AND s.branch_id = ?
      ORDER BY s.created_at DESC
      LIMIT ?
    `).all(branchId, limit) as TodaySaleRow[];
  }

  lowStockItems(branchId: string, threshold = 3): LowStockRow[] {
    return this.db.prepare(`
      SELECT
        s.product_id, p.name AS product_name, p.model_code,
        s.qty_on_hand,
        COALESCE(cat.name, '') AS category_name
      FROM v_stock_on_hand s
      JOIN products p ON p.id = s.product_id
      LEFT JOIN categories cat ON cat.id = p.category_id
      WHERE s.branch_id = ?
        AND s.qty_on_hand <= ?
        AND p.deleted_at IS NULL
        AND p.is_active = 1
      ORDER BY s.qty_on_hand ASC, p.name ASC
      LIMIT 50
    `).all(branchId, threshold) as LowStockRow[];
  }

  upcomingDues(branchId: string, limit = 30): UpcomingDueRow[] {
    return this.db.prepare(`
      SELECT
        isc.id AS schedule_id,
        isc.plan_id,
        c.full_name AS customer_name,
        isc.due_date,
        isc.amount_due,
        isc.seq_no
      FROM installment_schedule isc
      JOIN installment_plans ip ON ip.id = isc.plan_id
      JOIN sales s ON s.id = ip.sale_id
      LEFT JOIN customers c ON c.id = s.customer_id
      WHERE ip.status = 'active'
        AND s.branch_id = ?
        AND isc.due_date <= DATE('now', '+7 days')
        AND isc.due_date >= DATE('now', '-30 days')
      ORDER BY isc.due_date ASC
      LIMIT ?
    `).all(branchId, limit) as UpcomingDueRow[];
  }
}
