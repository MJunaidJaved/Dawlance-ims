import type { AnalyticsRepository, RangeFilter } from '../repositories/analytics.repository.js';
import type { ExpenseRepository } from '../repositories/expense.repository.js';
import type { Clock } from '../utils/dates.js';
import { addDays, shopToday } from '../utils/dateRange.js';

/** How far ahead the dashboard looks for installments falling due. */
const UPCOMING_DAYS = 7;
const DASHBOARD_LIST_LIMIT = 30;

/**
 * Orchestrates read-only report queries. All money stays as integer paisa;
 * profit / margin / change are derived by `@dawlance/shared` in the client.
 */
export class AnalyticsService {
  constructor(
    private readonly repo: AnalyticsRepository,
    private readonly expenseRepo: ExpenseRepository,
    private readonly clock: Clock,
  ) {}

  /** Everything that depends on the chosen period. */
  async overview(f: RangeFilter) {
    const [totals, expenses, collections] = await Promise.all([
      this.repo.totals(f),
      this.expenseRepo.total(f.branchId, f.from, f.to),
      this.repo.collections(f.branchId, f.from, f.to),
    ]);
    return { totals, expenses, collections };
  }

  /** Point-in-time figures that do not depend on a date range, so they are fetched once, not per period. */
  async snapshot(branchId: string, asOf: string | undefined) {
    const [receivables, pending, overdue] = await Promise.all([
      this.repo.receivables(),
      this.repo.pendingSummary(branchId),
      this.repo.overdueSummary(branchId, asOf ?? this.today()),
    ]);
    return { receivables, pending, overdue };
  }

  trends(f: RangeFilter) {
    return this.repo.daily(f);
  }

  async breakdown(f: RangeFilter, limit: number) {
    const [topProducts, byCategory, bySaleType] = await Promise.all([
      this.repo.topProducts(f, limit),
      this.repo.byCategory(f),
      this.repo.bySaleType(f),
    ]);
    return { top_products: topProducts, by_category: byCategory, by_sale_type: bySaleType };
  }

  hourly(f: RangeFilter) {
    return this.repo.hourly(f);
  }

  async collections(branchId: string, from: string, to: string) {
    const [byMethod, due, collected] = await Promise.all([
      this.repo.collections(branchId, from, to),
      this.repo.installmentsDue(branchId, from, to),
      this.repo.installmentsCollected(branchId, from, to),
    ]);
    return { by_method: byMethod, installments_due: due, installments_collected: collected };
  }

  async receivables(branchId: string, asOf: string | undefined) {
    const day = asOf ?? this.today();
    const [customers, plans, summary] = await Promise.all([
      this.repo.creditCustomers(),
      this.repo.overduePlans(branchId, day),
      this.repo.receivables(),
    ]);
    return { as_of: day, summary, customers, plans };
  }

  pendingPayments(branchId: string) {
    return this.repo.pendingPayments(branchId);
  }

  stockHistory(
    branchId: string, from: string, to: string,
    opts: { type?: string | undefined; productId?: string | undefined; categoryId?: string | undefined; limit: number; offset: number },
  ) {
    return this.repo.stockMovements(branchId, from, to, opts);
  }

  stockStatement(
    branchId: string, from: string, to: string,
    opts: { productId?: string | undefined; categoryId?: string | undefined },
  ) {
    return this.repo.stockStatement(branchId, from, to, opts);
  }

  supplierPayables() {
    return this.repo.supplierPayables();
  }

  closingHistory(branchId: string, limit: number) {
    return this.repo.closingHistory(branchId, limit);
  }

  saleReturns(branchId: string, from: string, to: string, limit: number) {
    return this.repo.saleReturns(branchId, from, to, limit);
  }

  auditLog(from: string, to: string, tableName: string | undefined, limit: number, offset: number) {
    return this.repo.auditLog(from, to, tableName, limit, offset);
  }

  upcomingDues(branchId: string, asOf: string | undefined) {
    return this.repo.upcomingDues(branchId, addDays(asOf ?? this.today(), UPCOMING_DAYS), DASHBOARD_LIST_LIMIT);
  }

  lowStock(branchId: string) {
    return this.repo.lowStockItems(branchId, DASHBOARD_LIST_LIMIT);
  }

  cashPosition(branchId: string, date: string) {
    return this.repo.cashPosition(branchId, date);
  }

  /** The shop's calendar date (Pakistan time), used when a request does not say which day it means. */
  today(): string {
    return shopToday(this.clock.nowMs());
  }
}
