import type { DbDriver } from '../db/driver.js';
import { SHOP_UTC_OFFSET_MINUTES, addDays, utcWindow } from '../utils/dateRange.js';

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

export interface DayAmountRow { date: string; amount: number }
export interface OverdueSummary { plans_behind: number; overdue_amount: number }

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

export interface CashPosition {
  cash_in: number; cash_out: number; expenses_cash: number; supplier_cash: number; refunds_cash: number;
}

export interface TodaySaleRow {
  id: string; sale_no: string; sale_type: string; total_payable: number; created_at: string; customer_name: string | null;
}

export interface UpcomingDueRow {
  schedule_id: string; plan_id: string; customer_name: string | null; due_date: string;
  seq_no: number; amount_due: number;
}

export interface LowStockRow {
  product_id: string; product_name: string; model_code: string; reorder_level: number;
  qty_on_hand: number; category_name: string;
}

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

/**
 * Running total of installments per live plan, oldest due first. Payments are applied oldest-due-first
 * (same rule as `v_plan_balance` / allocation), so the first row whose running total exceeds the plan's
 * `total_paid` is the oldest installment that is not fully covered. Takes one parameter: the branch id.
 */
const LIVE_PLAN_RUNNING_TOTALS = `cum AS (
  SELECT isc.id, isc.plan_id, isc.seq_no, isc.due_date, isc.amount_due,
         SUM(isc.amount_due) OVER (PARTITION BY isc.plan_id ORDER BY isc.due_date, isc.seq_no) AS cum_due
  FROM installment_schedule isc
  JOIN installment_plans ip ON ip.id = isc.plan_id
  JOIN sales s ON s.id = ip.sale_id
  WHERE ip.status IN ('active', 'defaulted') AND s.branch_id = ?
    AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale' AND rv.ref_id = s.id))`;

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
    const w = utcWindow(from, to);
    const rows = await this.driver.all<CollectionRow>(
      `SELECT ep.method AS method, ep.purpose AS purpose,
              COUNT(*) AS payments_count, SUM(ep.amount) AS amount
       FROM v_effective_payments ep
       WHERE ep.branch_id = ? AND ep.received_at >= ? AND ep.received_at < ?
         AND ep.is_opening_balance = 0
       GROUP BY ep.method, ep.purpose`,
      [branchId, w.start, w.end],
    );
    return rows.map(r => coerce(r, ['payments_count', 'amount']));
  }

  /** Installment money scheduled to fall due, per due date. Reversed sales and dead plans are ignored. */
  async installmentsDue(branchId: string, from: string, to: string): Promise<DayAmountRow[]> {
    const rows = await this.driver.all<DayAmountRow>(
      `SELECT isc.due_date AS date, SUM(isc.amount_due) AS amount
       FROM installment_schedule isc
       JOIN installment_plans ip ON ip.id = isc.plan_id
       JOIN sales s ON s.id = ip.sale_id
       WHERE s.branch_id = ? AND isc.due_date BETWEEN ? AND ?
         AND ip.status NOT IN ('cancelled', 'restructured') AND ${NOT_REVERSED_SALE}
       GROUP BY isc.due_date ORDER BY isc.due_date`,
      [branchId, from, to],
    );
    return rows.map(r => coerce(r, ['amount']));
  }

  /**
   * Installment money collected, per shop day. Payments are stored in UTC, so a payment received after
   * 19:00 UTC belongs to the next shop day. The result can hold two rows for the same shop day (one per UTC
   * day that feeds it); the caller adds them with `sumPaisa`, keeping money addition out of the backend.
   */
  async installmentsCollected(branchId: string, from: string, to: string): Promise<DayAmountRow[]> {
    const w = utcWindow(from, to);
    const rolloverHour = String(24 - SHOP_UTC_OFFSET_MINUTES / 60).padStart(2, '0');
    const rows = await this.driver.all<{ utc_date: string; next_day: number | string; amount: number }>(
      `SELECT SUBSTR(ep.received_at, 1, 10) AS utc_date,
              CASE WHEN SUBSTR(ep.received_at, 12, 2) >= '${rolloverHour}' THEN 1 ELSE 0 END AS next_day,
              SUM(ep.amount) AS amount
       FROM v_effective_payments ep
       WHERE ep.branch_id = ? AND ep.received_at >= ? AND ep.received_at < ?
         AND ep.purpose IN ('installment', 'early_settlement') AND ep.is_opening_balance = 0
       GROUP BY SUBSTR(ep.received_at, 1, 10), CASE WHEN SUBSTR(ep.received_at, 12, 2) >= '${rolloverHour}' THEN 1 ELSE 0 END
       ORDER BY utc_date`,
      [branchId, w.start, w.end],
    );
    return rows.map(r => ({ date: Number(r.next_day) === 1 ? addDays(r.utc_date, 1) : r.utc_date, amount: num(r.amount) }));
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
      `WITH ${LIVE_PLAN_RUNNING_TOTALS},
       base AS (
         SELECT ip.id AS plan_id, ip.sale_id, s.sale_no, s.customer_id,
                c.full_name AS customer_name, c.phone, ip.start_date, ip.installments_count,
                pb.total_scheduled, pb.total_paid,
                COALESCE((SELECT SUM(x.amount_due) FROM cum x WHERE x.plan_id = ip.id AND x.due_date <= ?), 0) AS due_to_date,
                (SELECT MIN(x.due_date) FROM cum x
                  WHERE x.plan_id = ip.id AND x.due_date <= ? AND x.cum_due > pb.total_paid) AS oldest_unpaid_due,
                (SELECT MIN(x.due_date) FROM cum x
                  WHERE x.plan_id = ip.id AND x.cum_due > pb.total_paid) AS next_due_date
         FROM installment_plans ip
         JOIN sales s ON s.id = ip.sale_id
         LEFT JOIN customers c ON c.id = s.customer_id
         JOIN v_plan_balance pb ON pb.plan_id = ip.id
         WHERE ip.status IN ('active', 'defaulted') AND s.branch_id = ? AND ${NOT_REVERSED_SALE})
       SELECT base.*,
              CASE WHEN base.due_to_date > base.total_paid
                   THEN base.due_to_date - base.total_paid ELSE 0 END AS overdue_amount
       FROM base
       ORDER BY base.start_date`,
      [branchId, asOf, asOf, branchId],
    );
    return rows.map(r => coerce(r, ['installments_count', 'total_scheduled', 'total_paid', 'due_to_date', 'overdue_amount']));
  }

  /** How many plans are behind and by how much in total, summed in SQL (no per-plan rows to ship). */
  async overdueSummary(branchId: string, asOf: string): Promise<OverdueSummary> {
    const row = await this.driver.get<OverdueSummary>(
      `SELECT COUNT(*) AS plans_behind, COALESCE(SUM(t.behind), 0) AS overdue_amount
       FROM (SELECT CASE WHEN due.due_to_date > pb.total_paid THEN due.due_to_date - pb.total_paid ELSE 0 END AS behind
             FROM installment_plans ip
             JOIN sales s ON s.id = ip.sale_id
             JOIN v_plan_balance pb ON pb.plan_id = ip.id
             JOIN (SELECT isc.plan_id, SUM(isc.amount_due) AS due_to_date
                   FROM installment_schedule isc WHERE isc.due_date <= ? GROUP BY isc.plan_id) due ON due.plan_id = ip.id
             WHERE ip.status IN ('active', 'defaulted') AND s.branch_id = ?
               AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale' AND rv.ref_id = s.id)) t
       WHERE t.behind > 0`,
      [asOf, branchId],
    );
    return coerce(row ?? { plans_behind: 0, overdue_amount: 0 }, ['plans_behind', 'overdue_amount']);
  }

  async stockMovements(
    branchId: string, from: string, to: string,
    opts: { type?: string | undefined; productId?: string | undefined; categoryId?: string | undefined; limit: number; offset: number },
  ): Promise<StockMovementRow[]> {
    const w = utcWindow(from, to);
    const params: unknown[] = [branchId, w.start, w.end];
    let where = `m.branch_id = ? AND m.created_at >= ? AND m.created_at < ?`;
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
      `COALESCE(SUM(CASE WHEN m.created_at >= ? AND m.created_at < ? AND m.movement_type IN (${types.map(t => `'${t}'`).join(',')}) THEN m.qty_change ELSE 0 END), 0)`;
    const groups: string[][] = [
      ['opening', 'purchase'],
      ['sale'],
      ['sale_return', 'repossession'],
      ['transfer_in'],
      ['transfer_out'],
      ['damage'],
      ['adjustment', 'return_to_supplier', 'reversal'],
    ];
    const w = utcWindow(from, to);
    const p: unknown[] = [];
    // opening balance before the first shop day
    const openingExpr = `COALESCE(SUM(CASE WHEN m.created_at < ? THEN m.qty_change ELSE 0 END), 0)`;
    p.push(w.start);
    const exprs = groups.map(g => { p.push(w.start, w.end); return sum(g); });
    // closing = everything up to the end of the last shop day
    const closingExpr = `COALESCE(SUM(CASE WHEN m.created_at < ? THEN m.qty_change ELSE 0 END), 0)`;
    p.push(w.end);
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
         AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale_return' AND rv.ref_id = sr.id)
       ORDER BY sr.return_date DESC, sr.created_at DESC
       LIMIT ?`,
      [branchId, from, to, limit],
    );
    return rows.map(r => coerce(r, ['refund_amount']));
  }

  async auditLog(from: string, to: string, tableName: string | undefined, limit: number, offset: number): Promise<AuditRow[]> {
    const w = utcWindow(from, to);
    const params: unknown[] = [w.start, w.end];
    let where = `a.created_at >= ? AND a.created_at < ?`;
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

  /**
   * Physical cash movement for one business date: verified cash received vs cash that left the drawer
   * (cash expenses + cash supplier payments + cash refunds). `cash_out` is summed in SQL so no money
   * arithmetic happens in application code.
   */
  async cashPosition(branchId: string, date: string): Promise<CashPosition> {
    const w = utcWindow(date, date);
    const row = await this.driver.get<CashPosition>(
      `SELECT t.*, (t.expenses_cash + t.supplier_cash + t.refunds_cash) AS cash_out FROM (SELECT
         (SELECT COALESCE(SUM(ep.amount), 0) FROM v_effective_payments ep
           WHERE ep.branch_id = ? AND ep.received_at >= ? AND ep.received_at < ? AND ep.method = 'cash'
             AND ep.is_opening_balance = 0) AS cash_in,
         (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e
           WHERE e.branch_id = ? AND e.expense_date = ? AND e.paid_from_cash = 1 AND e.voided_at IS NULL) AS expenses_cash,
         (SELECT COALESCE(SUM(sp.amount), 0) FROM supplier_payments sp
           WHERE sp.branch_id = ? AND sp.paid_on = ? AND sp.method = 'cash'
             AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'supplier_payment' AND rv.ref_id = sp.id)) AS supplier_cash,
         (SELECT COALESCE(SUM(sr.refund_amount), 0) FROM sale_returns sr JOIN sales s ON s.id = sr.sale_id
           WHERE s.branch_id = ? AND sr.return_date = ? AND sr.refund_method = 'cash'
             AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale_return' AND rv.ref_id = sr.id)) AS refunds_cash) t`,
      [branchId, w.start, w.end, branchId, date, branchId, date, branchId, date],
    );
    return coerce(row ?? { cash_in: 0, cash_out: 0, expenses_cash: 0, supplier_cash: 0, refunds_cash: 0 },
      ['cash_in', 'cash_out', 'expenses_cash', 'supplier_cash', 'refunds_cash']);
  }

  /** Installments not yet covered by payments and due on or before `upTo`, oldest first. */
  async upcomingDues(branchId: string, upTo: string, limit: number): Promise<UpcomingDueRow[]> {
    const rows = await this.driver.all<UpcomingDueRow>(
      `WITH ${LIVE_PLAN_RUNNING_TOTALS}
       SELECT cum.id AS schedule_id, cum.plan_id, c.full_name AS customer_name, cum.due_date, cum.seq_no,
              CASE WHEN cum.cum_due - pb.total_paid < cum.amount_due
                   THEN cum.cum_due - pb.total_paid ELSE cum.amount_due END AS amount_due
       FROM cum
       JOIN installment_plans ip ON ip.id = cum.plan_id
       JOIN sales s ON s.id = ip.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       JOIN v_plan_balance pb ON pb.plan_id = ip.id
       WHERE cum.due_date <= ? AND cum.cum_due > pb.total_paid
       ORDER BY cum.due_date ASC, cum.seq_no ASC
       LIMIT ?`,
      [branchId, upTo, limit],
    );
    return rows.map(r => coerce(r, ['seq_no', 'amount_due']));
  }

  async lowStockItems(branchId: string, limit: number): Promise<LowStockRow[]> {
    const rows = await this.driver.all<LowStockRow>(
      `SELECT p.id AS product_id, p.name AS product_name, p.model_code, p.reorder_level,
              s.qty_on_hand AS qty_on_hand,
              COALESCE(cat.name, '') AS category_name
       FROM products p
       JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE p.deleted_at IS NULL AND p.is_active = 1 AND s.qty_on_hand <= p.reorder_level
       ORDER BY s.qty_on_hand ASC, p.name ASC
       LIMIT ?`,
      [branchId, limit],
    );
    return rows.map(r => coerce(r, ['reorder_level', 'qty_on_hand']));
  }

  /** Live installment plans, for the older dashboard's "Active Installments" card. */
  async activePlanCount(branchId: string): Promise<number> {
    const row = await this.driver.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM installment_plans ip JOIN sales s ON s.id = ip.sale_id
       WHERE ip.status = 'active' AND s.branch_id = ? AND NOT EXISTS (SELECT 1 FROM reversals rv WHERE rv.ref_type = 'sale' AND rv.ref_id = s.id)`,
      [branchId],
    );
    return num(row?.n);
  }

  /** Sales made on one shop day, newest first (the older dashboard's "Today's Sales" list). */
  async salesOn(branchId: string, date: string, limit: number): Promise<TodaySaleRow[]> {
    const rows = await this.driver.all<TodaySaleRow>(
      `SELECT s.id, s.sale_no, s.sale_type, s.total_payable, s.created_at, c.full_name AS customer_name
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.branch_id = ? AND s.sale_date = ? AND s.is_opening_balance = 0 AND ${NOT_REVERSED_SALE}
       ORDER BY s.created_at DESC LIMIT ?`,
      [branchId, date, limit],
    );
    return rows.map(r => coerce(r, ['total_payable']));
  }
}
