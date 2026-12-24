import type { Request, Response } from 'express';
import type { AnalyticsService } from '../services/analytics.service.js';
import type { RangeFilter } from '../repositories/analytics.repository.js';
import { optionalId, parseLimit, parseOffset, parseRange, isIsoDate } from '../utils/dateRange.js';

const MOVEMENT_TYPES = new Set([
  'opening', 'purchase', 'sale', 'sale_return', 'transfer_out', 'transfer_in',
  'repossession', 'damage', 'adjustment', 'return_to_supplier', 'reversal',
]);

export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}

  private filter(req: Request): RangeFilter {
    const { from, to } = parseRange(req.query['from'], req.query['to'], this.service.today());
    return {
      branchId: req.actor!.branchId,
      from,
      to,
      productId: optionalId(req.query['productId']),
      categoryId: optionalId(req.query['categoryId']),
    };
  }

  /** Optional `asOf` (the shop's local date, sent by the browser); ignored unless it is a real date. */
  private asOf(req: Request): string | undefined {
    const raw = req.query['asOf'];
    return typeof raw === 'string' && isIsoDate(raw) ? raw : undefined;
  }

  overview = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.overview(this.filter(req)) });
  };

  snapshot = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.snapshot(req.actor!.branchId, this.asOf(req)) });
  };

  trends = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.trends(this.filter(req)) });
  };

  breakdown = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.breakdown(this.filter(req), parseLimit(req.query['limit'], 10, 100)) });
  };

  hourly = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.hourly(this.filter(req)) });
  };

  collections = async (req: Request, res: Response): Promise<void> => {
    const f = this.filter(req);
    res.json({ data: await this.service.collections(f.branchId, f.from, f.to) });
  };

  receivables = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.receivables(req.actor!.branchId, this.asOf(req)) });
  };

  pendingPayments = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.pendingPayments(req.actor!.branchId) });
  };

  stockHistory = async (req: Request, res: Response): Promise<void> => {
    const f = this.filter(req);
    const rawType = req.query['type'];
    const type = typeof rawType === 'string' && MOVEMENT_TYPES.has(rawType) ? rawType : undefined;
    res.json({
      data: await this.service.stockHistory(f.branchId, f.from, f.to, {
        type, productId: f.productId, categoryId: f.categoryId,
        limit: parseLimit(req.query['limit'], 200, 1000), offset: parseOffset(req.query['offset']),
      }),
    });
  };

  stockStatement = async (req: Request, res: Response): Promise<void> => {
    const f = this.filter(req);
    res.json({ data: await this.service.stockStatement(f.branchId, f.from, f.to, { productId: f.productId, categoryId: f.categoryId }) });
  };

  supplierPayables = async (_req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.supplierPayables() });
  };

  closingHistory = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.closingHistory(req.actor!.branchId, parseLimit(req.query['limit'], 90, 500)) });
  };

  saleReturns = async (req: Request, res: Response): Promise<void> => {
    const f = this.filter(req);
    res.json({ data: await this.service.saleReturns(f.branchId, f.from, f.to, parseLimit(req.query['limit'], 200, 1000)) });
  };

  auditLog = async (req: Request, res: Response): Promise<void> => {
    const { from, to } = parseRange(req.query['from'], req.query['to'], this.service.today());
    const t = req.query['table'];
    const table = typeof t === 'string' && /^[a-z_]{1,40}$/.test(t) ? t : undefined;
    res.json({ data: await this.service.auditLog(from, to, table, parseLimit(req.query['limit'], 200, 1000), parseOffset(req.query['offset'])) });
  };

  upcomingDues = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.upcomingDues(req.actor!.branchId, this.asOf(req)) });
  };

  legacySummary = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.legacySummary(req.actor!.branchId, this.asOf(req)) });
  };

  legacyTodaySales = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.legacyTodaySales(req.actor!.branchId, this.asOf(req)) });
  };

  lowStock = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.service.lowStock(req.actor!.branchId) });
  };

  cashPosition = async (req: Request, res: Response): Promise<void> => {
    const { from } = parseRange(req.query['date'], req.query['date'], this.service.today());
    res.json({ data: await this.service.cashPosition(req.actor!.branchId, from) });
  };
}
