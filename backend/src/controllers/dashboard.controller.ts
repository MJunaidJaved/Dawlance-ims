import type { Request, Response } from 'express';
import type { DashboardRepository, DashboardSummary, TodaySaleRow, UpcomingDueRow, LowStockRow } from '../repositories/dashboard.repository.js';
import { SimpleCache } from '../utils/SimpleCache.js';

const summaryCache   = new SimpleCache<DashboardSummary>(30_000);
const salesCache     = new SimpleCache<TodaySaleRow[]>(30_000);
const duesCache      = new SimpleCache<UpcomingDueRow[]>(60_000);
const lowStockCache  = new SimpleCache<LowStockRow[]>(120_000);

export class DashboardController {
  constructor(private readonly repo: DashboardRepository) {}

  summary = (req: Request, res: Response): void => {
    const branchId = req.actor!.branchId;
    const cached = summaryCache.get(branchId);
    if (cached) { res.status(200).json({ data: cached }); return; }
    const data = this.repo.summary(branchId);
    summaryCache.set(branchId, data);
    res.status(200).json({ data });
  };

  todaySales = (req: Request, res: Response): void => {
    const branchId = req.actor!.branchId;
    const cached = salesCache.get(branchId);
    if (cached) { res.status(200).json({ data: cached }); return; }
    const data = this.repo.todaySales(branchId);
    salesCache.set(branchId, data);
    res.status(200).json({ data });
  };

  upcomingDues = (req: Request, res: Response): void => {
    const branchId = req.actor!.branchId;
    const cached = duesCache.get(branchId);
    if (cached) { res.status(200).json({ data: cached }); return; }
    const data = this.repo.upcomingDues(branchId);
    duesCache.set(branchId, data);
    res.status(200).json({ data });
  };

  lowStock = (req: Request, res: Response): void => {
    const branchId = req.actor!.branchId;
    const cached = lowStockCache.get(branchId);
    if (cached) { res.status(200).json({ data: cached }); return; }
    const data = this.repo.lowStockItems(branchId);
    lowStockCache.set(branchId, data);
    res.status(200).json({ data });
  };
}
