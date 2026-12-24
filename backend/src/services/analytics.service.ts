import type { AnalyticsRepository, RangeFilter } from '../repositories/analytics.repository.js';
import type { ExpenseRepository } from '../repositories/expense.repository.js';
import type { Clock } from '../utils/dates.js';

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

  async overview(f: RangeFilter) {
    const [totals, returns, receivables, pending, lowStock, stockValue, expenses] = await Promise.all([
      this.repo.totals(f),
      this.repo.returnsTotal(f.branchId, f.from, f.to),
      this.repo.receivables(),
      this.repo.pendingSummary(f.branchId),
      this.repo.lowStockCount(f.branchId),
      this.repo.stockValue(f.branchId),
      this.expenseRepo.total(f.branchId, f.from, f.to),
    ]);
    const collections = await this.repo.collections(f.branchId, f.from, f.to);
    return { totals, returns, receivables, pending, expenses, low_stock_count: lowStock, stock_value: stockValue, collections };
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
    const [byMethod, byDay, pending] = await Promise.all([
      this.repo.collections(branchId, from, to),
      this.repo.collectionsByDay(branchId, from, to),
      this.repo.pendingSummary(branchId),
    ]);
    return { by_method: byMethod, by_day: byDay, pending };
  }

  async receivables(branchId: string, asOf: string | undefined) {
    const day = asOf ?? this.clock.today();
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

  cashPosition(branchId: string, date: string) {
    return this.repo.cashPosition(branchId, date);
  }

  today(): string {
    return this.clock.today();
  }
}
