import type { DbDriver } from '../db/driver.js';

/**
 * Read-only reporting queries. Written once against the portable `DbDriver`
 * (SQLite on the branch PC, Postgres on the web) — keep SQL to the common subset.
 *
 * Money is returned as integer paisa SUMs. Profit, margin and period-over-period
 * change are NOT computed here; they are computed by `@dawlance/shared`.
 *
 * Conventions
 *  - Reversed sales are excluded everywhere (same rule as `v_customer_balance`).
 *  - Imported opening-balance sales/payments are not trading activity and are excluded.
 *  - Money collected is read ONLY through `v_effective_payments` (invariant 8).
 *  - With no product/category filter the figures are sale-level (`total_payable`);
 *    with a filter they are line-level (`sale_items.line_total`) because a sale
 *    can mix products.
 */

export interface RangeFilter {
  readonly branchId: string;
  readonly from: string; // YYYY-MM-DD inclusive
  readonly to: string; // YYYY-MM-DD inclusive
  readonly productId?: string | undefined;
  readonly categoryId?: string | undefined;
}

export interface Totals {
  sales_count: number;
  revenue: number;
  discount: number;
  cost: number;
  units: number;
}

export interface DailyRow extends Totals { date: string }
export interface SaleTypeRow { sale_type: string; sales_count: number; revenue: number }
export interface TopProductRow {
  product_id: string; name: string; model_code: string; category_name: string;
  units: number; revenue: number; cost: number; sales_count: number;
}
export interface CategoryRow {
  category_id: string; category_name: string; units: number; revenue: number; cost: number;
}
export interface HourRow { hour_key: string; sales_count: number; revenue: number }
export interface CollectionRow { method: string; purpose: string; payments_count: number; amount: number }
export interface PendingSummary { pending_count: number; pending_amount: number }
export interface ReceivablesSummary { customers_owing: number; outstanding: number }

export interface OverduePlanRow {
  plan_id: string; sale_id: string; sale_no: string; customer_id: string | null;
  customer_name: string | null; phone: string | null; start_date: string;
  installments_count: number; total_scheduled: number; total_paid: number;
  due_to_date: number; overdue_amount: number; oldest_unpaid_due: string | null;
  next_due_date: string | null;
}

export interface CollectionsDayRow { date: string; expected: number; collected: number }

export interface CreditCustomerRow {
  customer_id: string; full_name: string; phone: string | null; balance: number;
  last_payment_date: string | null; first_credit_date: string | null;
}

export interface StockMovementRow {
  id: string; created_at: string; movement_type: string; qty_change: number;
  product_id: string; product_name: string; model_code: string;
  reason: string | null; ref_type: string | null; ref_id: string | null;
  unit_cost: number | null; created_by_name: string | null;
}

export interface StockStatementRow {
  product_id: string; product_name: string; model_code: string; category_name: string;
  opening: number; purchased: number; sold: number; returned: number;
  transfer_in: number; transfer_out: number; damaged: number; adjusted: number; closing: number;
}

export interface SupplierPayableRow {
  supplier_id: string; name: string; phone: string | null;
  opening_balance: number; purchased: number; paid: number;
}

export interface ClosingHistoryRow {
  id: string; closing_no: string; business_date: string; opening_cash: number;
  system_cash_in: number; system_cash_out: number; counted_cash: number;
  difference: number; explanation: string | null; closed_by_name: string | null; created_at: string;
}

export interface SaleReturnListRow {
  id: string; return_no: string; return_date: string; reason: string;
  refund_amount: number; refund_method: string | null; sale_id: string; sale_no: string;
  customer_name: string | null;
}

export interface AuditRow {
  id: string; table_name: string; record_id: string; action: string;
  user_id: string | null; user_name: string | null; created_at: string;
}

export interface CashPosition { cash_in: number; expenses_cash: number; supplier_cash: number; refunds_cash: number }

export interface PendingPaymentRow {
  id: string; receipt_no: string; method: string; amount: number; received_at: string;
  transaction_ref: string | null; customer_name: string | null;
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

function coerce<T extends object>(row: T, keys: ReadonlyArray<keyof T>): T {
  const out = { ...row } as Record<string, unknown>;
  for (const k of keys) out[k as string] = num(out[k as string]);
  return out as T;
}

const NOT_REVERSED_SALE = `NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale' AND rv.ref_id = s.id)`;

interface SalesBase {
  readonly from: string;
  readonly rev: string;
  readonly disc: string;
  readonly cost: string;
  readonly units: string;
  readonly cnt: string;
  readonly where: string;
  readonly params: unknown[];
}

export class AnalyticsRepository {
  constructor(private readonly driver: DbDriver) {}

  /** Sale-level fragments when unfiltered, line-level when a product/category filter is active. */
  private salesBase(f: RangeFilter): SalesBase {
    const params: unknown[] = [f.branchId, f.from, f.to];
    const baseWhere =
      `s.branch_id = ? AND s.sale_date BETWEEN ? AND ? AND s.is_opening_balance = 0 AND ${NOT_REVERSED_SALE}`;
    if (!f.productId && !f.categoryId) {
      return {
        from: `sales s LEFT JOIN (
                 SELECT sale_id, SUM(CAST(unit_cost AS BIGINT) * quantity) AS cost, SUM(quantity) AS units
                 FROM sale_items GROUP BY sale_id) ic ON ic.sale_id = s.id`,
        rev: 's.total_payable',
        disc: 's.discount_amount',
        cost: 'COALESCE(ic.cost, 0)',
        units: 'COALESCE(ic.units, 0)',
        cnt: 'COUNT(*)',
        where: baseWhere,
        params,
      };
    }
    let where = baseWhere;
    if (f.productId) { where += ' AND si.product_id = ?'; params.push(f.productId); }
    if (f.categoryId) { where += ' AND p.category_id = ?'; params.push(f.categoryId); }
    return {
      from: `sales s JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id`,
      rev: 'si.line_total',
      disc: 'si.line_discount',
      cost: 'CAST(si.unit_cost AS BIGINT) * si.quantity',
      units: 'si.quantity',
      cnt: 'COUNT(DISTINCT s.id)',
      where,
      params,
    };
  }

  async totals(f: RangeFilter): Promise<Totals> {
    const b = this.salesBase(f);
    const row = await this.driver.get<Totals>(
      `SELECT ${b.cnt} AS sales_count,
              COALESCE(SUM(${b.rev}), 0) AS revenue,
              COALESCE(SUM(${b.disc}), 0) AS discount,
              COALESCE(SUM(${b.cost}), 0) AS cost,
              COALESCE(SUM(${b.units}), 0) AS units
       FROM ${b.from} WHERE ${b.where}`,
      b.params,
    );
    return coerce(row ?? { sales_count: 0, revenue: 0, discount: 0, cost: 0, units: 0 },
      ['sales_count', 'revenue', 'discount', 'cost', 'units']);
  }

  async daily(f: RangeFilter): Promise<DailyRow[]> {
    const b = this.salesBase(f);
    const rows = await this.driver.all<DailyRow>(
      `SELECT s.sale_date AS date, ${b.cnt} AS sales_count,
              COALESCE(SUM(${b.rev}), 0) AS revenue,
              COALESCE(SUM(${b.disc}), 0) AS discount,
              COALESCE(SUM(${b.cost}), 0) AS cost,
              COALESCE(SUM(${b.units}), 0) AS units
       FROM ${b.from} WHERE ${b.where}
       GROUP BY s.sale_date ORDER BY s.sale_date`,
      b.params,
    );
    return rows.map(r => coerce(r, ['sales_count', 'revenue', 'discount', 'cost', 'units']));
  }

  async bySaleType(f: RangeFilter): Promise<SaleTypeRow[]> {
    const b = this.salesBase(f);
    const rows = await this.driver.all<SaleTypeRow>(
      `SELECT s.sale_type AS sale_type, ${b.cnt} AS sales_count, COALESCE(SUM(${b.rev}), 0) AS revenue
       FROM ${b.from} WHERE ${b.where}
       GROUP BY s.sale_type ORDER BY revenue DESC`,
      b.params,
    );
    return rows.map(r => coerce(r, ['sales_count', 'revenue']));
  }

  /** Counts per UTC hour; the caller shifts to shop-local time via `bucketHeatmap`. */
  async hourly(f: RangeFilter): Promise<HourRow[]> {
    const b = this.salesBase(f);
    const rows = await this.driver.all<HourRow>(
      `SELECT SUBSTR(s.created_at, 1, 13) AS hour_key, ${b.cnt} AS sales_count,
              COALESCE(SUM(${b.rev}), 0) AS revenue
       FROM ${b.from} WHERE ${b.where}
       GROUP BY SUBSTR(s.created_at, 1, 13) ORDER BY hour_key`,
      b.params,
    );
    return rows.map(r => coerce(r, ['sales_count', 'revenue']));
  }

  private lineWhere(f: RangeFilter): { where: string; params: unknown[] } {
    const params: unknown[] = [f.branchId, f.from, f.to];
    let where =
      `s.branch_id = ? AND s.sale_date BETWEEN ? AND ? AND s.is_opening_balance = 0 AND ${NOT_REVERSED_SALE}`;
    if (f.productId) { where += ' AND si.product_id = ?'; params.push(f.productId); }
    if (f.categoryId) { where += ' AND p.category_id = ?'; params.push(f.categoryId); }
    return { where, params };
  }

  async topProducts(f: RangeFilter, limit: number): Promise<TopProductRow[]> {
    const { where, params } = this.lineWhere(f);
    const rows = await this.driver.all<TopProductRow>(
      `SELECT p.id AS product_id, p.name AS name, p.model_code AS model_code,
              COALESCE(cat.name, 'Uncategorised') AS category_name,
              SUM(si.quantity) AS units,
              SUM(si.line_total) AS revenue,
              SUM(CAST(si.unit_cost AS BIGINT) * si.quantity) AS cost,
              COUNT(DISTINCT s.id) AS sales_count
       FROM sales s
       JOIN sale_items si ON si.sale_id = s.id
       JOIN products p ON p.id = si.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE ${where}
       GROUP BY p.id, p.name, p.model_code, cat.name
       ORDER BY units DESC, revenue DESC
       LIMIT ?`,
      [...params, limit],
    );
    return rows.map(r => coerce(r, ['units', 'revenue', 'cost', 'sales_count']));
  }

  async byCategory(f: RangeFilter): Promise<CategoryRow[]> {
    const { where, params } = this.lineWhere(f);
    const rows = await this.driver.all<CategoryRow>(
      `SELECT COALESCE(p.category_id, '') AS category_id,
              COALESCE(cat.name, 'Uncategorised') AS category_name,
              SUM(si.quantity) AS units,
              SUM(si.line_total) AS revenue,
              SUM(CAST(si.unit_cost AS BIGINT) * si.quantity) AS cost
       FROM sales s
       JOIN sale_items si ON si.sale_id = s.id
       JOIN products p ON p.id = si.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE ${where}
       GROUP BY p.category_id, cat.name
       ORDER BY revenue DESC`,
      params,
    );
    return rows.map(r => coerce(r, ['units', 'revenue', 'cost']));
  }

  /** Verified money collected, grouped by method and purpose. */
  async collections(branchId: string, from: string, to: string): Promise<CollectionRow[]> {
    const rows = await this.driver.all<CollectionRow>(
      `SELECT ep.method AS method, ep.purpose AS purpose,
              COUNT(*) AS payments_count, SUM(ep.amount) AS amount
       FROM v_effective_payments ep
       WHERE ep.branch_id = ? AND SUBSTR(ep.received_at, 1, 10) BETWEEN ? AND ?
         AND ep.is_opening_balance = 0
       GROUP BY ep.method, ep.purpose`,
      [branchId, from, to],
    );
    return rows.map(r => coerce(r, ['payments_count', 'amount']));
  }

  /** Installment money expected (schedule due in range) vs collected, per day. */
  async collectionsByDay(branchId: string, from: string, to: string): Promise<CollectionsDayRow[]> {
    const expected = await this.driver.all<{ date: string; expected: number }>(
      `SELECT isc.due_date AS date, SUM(isc.amount_due) AS expected
       FROM installment_schedule isc
       JOIN installment_plans ip ON ip.id = isc.plan_id
       JOIN sales s ON s.id = ip.sale_id
       WHERE s.branch_id = ? AND isc.due_date BETWEEN ? AND ?
         AND ip.status NOT IN ('cancelled', 'restructured')
       GROUP BY isc.due_date`,
      [branchId, from, to],
    );
    const collected = await this.driver.all<{ date: string; collected: number }>(
      `SELECT SUBSTR(ep.received_at, 1, 10) AS date, SUM(ep.amount) AS collected
       FROM v_effective_payments ep
       WHERE ep.branch_id = ? AND SUBSTR(ep.received_at, 1, 10) BETWEEN ? AND ?
         AND ep.purpose IN ('installment', 'early_settlement') AND ep.is_opening_balance = 0
       GROUP BY SUBSTR(ep.received_at, 1, 10)`,
      [branchId, from, to],
    );
    const map = new Map<string, CollectionsDayRow>();
    for (const e of expected) map.set(e.date, { date: e.date, expected: num(e.expected), collected: 0 });
    for (const c of collected) {
      const cur = map.get(c.date) ?? { date: c.date, expected: 0, collected: 0 };
      cur.collected = num(c.collected);
      map.set(c.date, cur);
    }
    return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async pendingSummary(branchId: string): Promise<PendingSummary> {
    const row = await this.driver.get<PendingSummary>(
      `SELECT COUNT(*) AS pending_count, COALESCE(SUM(amount), 0) AS pending_amount
       FROM v_pending_payments WHERE branch_id = ?`,
      [branchId],
    );
    return coerce(row ?? { pending_count: 0, pending_amount: 0 }, ['pending_count', 'pending_amount']);
  }

  async pendingPayments(branchId: string): Promise<PendingPaymentRow[]> {
    const rows = await this.driver.all<PendingPaymentRow>(
      `SELECT pp.id, pp.receipt_no, pp.method, pp.amount, pp.received_at, pp.transaction_ref,
              c.full_name AS customer_name
       FROM v_pending_payments pp
       LEFT JOIN customers c ON c.id = pp.customer_id
       WHERE pp.branch_id = ?
       ORDER BY pp.received_at ASC
       LIMIT 500`,
      [branchId],
    );
    return rows.map(r => coerce(r, ['amount']));
  }

  async receivables(): Promise<ReceivablesSummary> {
    const row = await this.driver.get<ReceivablesSummary>(
      `SELECT COUNT(*) AS customers_owing, COALESCE(SUM(b.balance), 0) AS outstanding
       FROM v_customer_balance b
       JOIN customers c ON c.id = b.customer_id
       WHERE b.balance > 0 AND c.deleted_at IS NULL`,
    );
    return coerce(row ?? { customers_owing: 0, outstanding: 0 }, ['customers_owing', 'outstanding']);
  }

  async creditCustomers(): Promise<CreditCustomerRow[]> {
    const rows = await this.driver.all<CreditCustomerRow>(
      `SELECT c.id AS customer_id, c.full_name, c.phone, b.balance,
              (SELECT MAX(SUBSTR(ep.received_at, 1, 10)) FROM v_effective_payments ep
                 WHERE ep.customer_id = c.id) AS last_payment_date,
              (SELECT MIN(s.sale_date) FROM sales s
                 WHERE s.customer_id = c.id AND s.sale_type IN ('credit', 'installment')
                   AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale' AND rv.ref_id = s.id)
              ) AS first_credit_date
       FROM v_customer_balance b
       JOIN customers c ON c.id = b.customer_id
       WHERE b.balance > 0 AND c.deleted_at IS NULL
       ORDER BY b.balance DESC
       LIMIT 1000`,
    );
    return rows.map(r => coerce(r, ['balance']));
  }

  /**
   * Active plans with money due up to `asOf` that has not been covered by payments.
   * Payments are applied oldest-due-first (same rule as `v_plan_balance` / allocation),
   * so the oldest unpaid due date is the first schedule row whose running total exceeds `total_paid`.
   */
  async overduePlans(branchId: string, asOf: string): Promise<OverduePlanRow[]> {
    const rows = await this.driver.all<OverduePlanRow>(
      `WITH cum AS (
         SELECT isc.plan_id, isc.due_date, isc.amount_due,
                SUM(isc.amount_due) OVER (PARTITION BY isc.plan_id ORDER BY isc.due_date, isc.seq_no) AS cum_due
         FROM installment_schedule isc),
       base AS (
         SELECT ip.id AS plan_id, ip.sale_id, s.sale_no, s.customer_id,
                c.full_name AS customer_name, c.phone, ip.start_date, ip.installments_count,
                pb.total_scheduled, pb.total_paid,
                COALESCE((SELECT SUM(x.amount_due) FROM installment_schedule x
                           WHERE x.plan_id = ip.id AND x.due_date <= ?), 0) AS due_to_date,
                (SELECT MIN(cum.due_date) FROM cum
                  WHERE cum.plan_id = ip.id AND cum.due_date <= ? AND cum.cum_due > pb.total_paid) AS oldest_unpaid_due,
                (SELECT MIN(cum.due_date) FROM cum
                  WHERE cum.plan_id = ip.id AND cum.cum_due > pb.total_paid) AS next_due_date
         FROM installment_plans ip
         JOIN sales s ON s.id = ip.sale_id
         LEFT JOIN customers c ON c.id = s.customer_id
         JOIN v_plan_balance pb ON pb.plan_id = ip.id
         WHERE ip.status IN ('active', 'defaulted') AND s.branch_id = ?)
       SELECT base.*,
              CASE WHEN base.due_to_date > base.total_paid
                   THEN base.due_to_date - base.total_paid ELSE 0 END AS overdue_amount
       FROM base
       ORDER BY base.start_date`,
      [asOf, asOf, branchId],
    );
    return rows.map(r => coerce(r, ['installments_count', 'total_scheduled', 'total_paid', 'due_to_date', 'overdue_amount']));
  }

  async stockMovements(
    branchId: string, from: string, to: string,
    opts: { type?: string | undefined; productId?: string | undefined; categoryId?: string | undefined; limit: number; offset: number },
  ): Promise<StockMovementRow[]> {
    const params: unknown[] = [branchId, from, to];
    let where = `m.branch_id = ? AND SUBSTR(m.created_at, 1, 10) BETWEEN ? AND ?`;
    if (opts.type) { where += ' AND m.movement_type = ?'; params.push(opts.type); }
    if (opts.productId) { where += ' AND m.product_id = ?'; params.push(opts.productId); }
    if (opts.categoryId) { where += ' AND p.category_id = ?'; params.push(opts.categoryId); }
    params.push(opts.limit, opts.offset);
    const rows = await this.driver.all<StockMovementRow>(
      `SELECT m.id, m.created_at, m.movement_type, m.qty_change, m.product_id,
              p.name AS product_name, p.model_code, m.reason, m.ref_type, m.ref_id, m.unit_cost,
              u.full_name AS created_by_name
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       LEFT JOIN users u ON u.id = m.created_by
       WHERE ${where}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ? OFFSET ?`,
      params,
    );
    return rows.map(r => coerce(r, ['qty_change']));
  }

  /** Per product: Opening + movements in range = Closing. Reversed movements are ignored. */
  async stockStatement(
    branchId: string, from: string, to: string,
    opts: { productId?: string | undefined; categoryId?: string | undefined },
  ): Promise<StockStatementRow[]> {
    const sum = (types: string[]): string =>
      `COALESCE(SUM(CASE WHEN SUBSTR(m.created_at, 1, 10) BETWEEN ? AND ? AND m.movement_type IN (${types.map(t => `'${t}'`).join(',')}) THEN m.qty_change ELSE 0 END), 0)`;
    const groups: string[][] = [
      ['opening', 'purchase'],
      ['sale'],
      ['sale_return', 'repossession'],
      ['transfer_in'],
      ['transfer_out'],
      ['damage'],
      ['adjustment', 'return_to_supplier', 'reversal'],
    ];
    const p: unknown[] = [];
    // opening balance before range
    const openingExpr = `COALESCE(SUM(CASE WHEN SUBSTR(m.created_at, 1, 10) < ? THEN m.qty_change ELSE 0 END), 0)`;
    p.push(from);
    const exprs = groups.map(g => { p.push(from, to); return sum(g); });
    // closing = everything up to `to`
    const closingExpr = `COALESCE(SUM(CASE WHEN SUBSTR(m.created_at, 1, 10) <= ? THEN m.qty_change ELSE 0 END), 0)`;
    p.push(to);
    p.push(branchId);
    let where = `m.branch_id = ? AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'stock_movement' AND rv.ref_id = m.id)`;
    if (opts.productId) { where += ' AND m.product_id = ?'; p.push(opts.productId); }
    if (opts.categoryId) { where += ' AND pr.category_id = ?'; p.push(opts.categoryId); }
    const rows = await this.driver.all<StockStatementRow>(
      `SELECT m.product_id AS product_id, pr.name AS product_name, pr.model_code AS model_code,
              COALESCE(cat.name, 'Uncategorised') AS category_name,
              ${openingExpr} AS opening,
              ${exprs[0]} AS purchased,
              ${exprs[1]} AS sold,
              ${exprs[2]} AS returned,
              ${exprs[3]} AS transfer_in,
              ${exprs[4]} AS transfer_out,
              ${exprs[5]} AS damaged,
              ${exprs[6]} AS adjusted,
              ${closingExpr} AS closing
       FROM stock_movements m
       JOIN products pr ON pr.id = m.product_id
       LEFT JOIN categories cat ON cat.id = pr.category_id
       WHERE ${where}
       GROUP BY m.product_id, pr.name, pr.model_code, cat.name
       ORDER BY pr.name`,
      p,
    );
    return rows
      .map(r => coerce(r, ['opening', 'purchased', 'sold', 'returned', 'transfer_in', 'transfer_out', 'damaged', 'adjusted', 'closing']))
      .filter(r => r.opening !== 0 || r.purchased !== 0 || r.sold !== 0 || r.returned !== 0 ||
        r.transfer_in !== 0 || r.transfer_out !== 0 || r.damaged !== 0 || r.adjusted !== 0 || r.closing !== 0);
  }

  async supplierPayables(): Promise<SupplierPayableRow[]> {
    const rows = await this.driver.all<SupplierPayableRow>(
      `SELECT sp.id AS supplier_id, sp.name, sp.phone, sp.opening_balance,
              COALESCE((SELECT SUM(pu.total_amount) FROM purchases pu WHERE pu.supplier_id = sp.id), 0) AS purchased,
              COALESCE((SELECT SUM(pay.amount) FROM supplier_payments pay WHERE pay.supplier_id = sp.id), 0) AS paid
       FROM suppliers sp
       WHERE sp.deleted_at IS NULL
       ORDER BY sp.name`,
    );
    return rows.map(r => coerce(r, ['opening_balance', 'purchased', 'paid']));
  }

  async closingHistory(branchId: string, limit: number): Promise<ClosingHistoryRow[]> {
    const rows = await this.driver.all<ClosingHistoryRow>(
      `SELECT dc.id, dc.closing_no, dc.business_date, dc.opening_cash, dc.system_cash_in,
              dc.system_cash_out, dc.counted_cash, dc.difference, dc.explanation, dc.created_at,
              u.full_name AS closed_by_name
       FROM day_closings dc
       LEFT JOIN users u ON u.id = dc.closed_by
       WHERE dc.branch_id = ?
       ORDER BY dc.business_date DESC
       LIMIT ?`,
      [branchId, limit],
    );
    return rows.map(r => coerce(r, ['opening_cash', 'system_cash_in', 'system_cash_out', 'counted_cash', 'difference']));
  }

  async saleReturns(branchId: string, from: string, to: string, limit: number): Promise<SaleReturnListRow[]> {
    const rows = await this.driver.all<SaleReturnListRow>(
      `SELECT sr.id, sr.return_no, sr.return_date, sr.reason, sr.refund_amount, sr.refund_method,
              sr.sale_id, s.sale_no, c.full_name AS customer_name
       FROM sale_returns sr
       JOIN sales s ON s.id = sr.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.branch_id = ? AND sr.return_date BETWEEN ? AND ?
       ORDER BY sr.return_date DESC, sr.created_at DESC
       LIMIT ?`,
      [branchId, from, to, limit],
    );
    return rows.map(r => coerce(r, ['refund_amount']));
  }

  async returnsTotal(branchId: string, from: string, to: string): Promise<{ returns_count: number; refund_amount: number }> {
    const row = await this.driver.get<{ returns_count: number; refund_amount: number }>(
      `SELECT COUNT(*) AS returns_count, COALESCE(SUM(sr.refund_amount), 0) AS refund_amount
       FROM sale_returns sr JOIN sales s ON s.id = sr.sale_id
       WHERE s.branch_id = ? AND sr.return_date BETWEEN ? AND ?`,
      [branchId, from, to],
    );
    return coerce(row ?? { returns_count: 0, refund_amount: 0 }, ['returns_count', 'refund_amount']);
  }

  async auditLog(from: string, to: string, tableName: string | undefined, limit: number, offset: number): Promise<AuditRow[]> {
    const params: unknown[] = [from, to];
    let where = `SUBSTR(a.created_at, 1, 10) BETWEEN ? AND ?`;
    if (tableName) { where += ' AND a.table_name = ?'; params.push(tableName); }
    params.push(limit, offset);
    return this.driver.all<AuditRow>(
      `SELECT a.id, a.table_name, a.record_id, a.action, a.user_id, u.full_name AS user_name, a.created_at
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       WHERE ${where}
       ORDER BY a.created_at DESC
       LIMIT ? OFFSET ?`,
      params,
    );
  }

  async lowStockCount(branchId: string): Promise<number> {
    const row = await this.driver.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       WHERE p.deleted_at IS NULL AND p.is_active = 1
         AND COALESCE(s.qty_on_hand, 0) <= p.reorder_level`,
      [branchId],
    );
    return num(row?.cnt);
  }

  async stockValue(branchId: string): Promise<{ units: number; value: number }> {
    const row = await this.driver.get<{ units: number; value: number }>(
      `SELECT COALESCE(SUM(s.qty_on_hand), 0) AS units,
              COALESCE(SUM(CAST(s.qty_on_hand AS BIGINT) * p.cost_price), 0) AS value
       FROM v_stock_on_hand s JOIN products p ON p.id = s.product_id
       WHERE s.branch_id = ? AND s.qty_on_hand > 0 AND p.deleted_at IS NULL`,
      [branchId],
    );
    return coerce(row ?? { units: 0, value: 0 }, ['units', 'value']);
  }

  /** Physical cash movement for one business date: verified cash received vs cash that left the drawer. */
  async cashPosition(branchId: string, date: string): Promise<CashPosition> {
    const one = async (sql: string): Promise<number> =>
      num((await this.driver.get<{ v: number }>(sql, [branchId, date]))?.v);
    const [cashIn, expenses, supplier, refunds] = await Promise.all([
      one(`SELECT COALESCE(SUM(ep.amount), 0) AS v FROM v_effective_payments ep
           WHERE ep.branch_id = ? AND SUBSTR(ep.received_at, 1, 10) = ? AND ep.method = 'cash' AND ep.is_opening_balance = 0`),
      one(`SELECT COALESCE(SUM(amount), 0) AS v FROM expenses
           WHERE branch_id = ? AND expense_date = ? AND paid_from_cash = 1 AND voided_at IS NULL`),
      one(`SELECT COALESCE(SUM(amount), 0) AS v FROM supplier_payments
           WHERE branch_id = ? AND paid_on = ? AND method = 'cash'
             AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'supplier_payment' AND rv.ref_id = supplier_payments.id)`),
      one(`SELECT COALESCE(SUM(sr.refund_amount), 0) AS v FROM sale_returns sr JOIN sales s ON s.id = sr.sale_id
           WHERE s.branch_id = ? AND sr.return_date = ? AND sr.refund_method = 'cash'`),
    ]);
    return { cash_in: cashIn, expenses_cash: expenses, supplier_cash: supplier, refunds_cash: refunds };
  }
}
