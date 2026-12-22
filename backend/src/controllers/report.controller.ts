import type { Request, Response } from 'express';
import type { ReportService } from '../services/report.service.js';

export class ReportController {
  constructor(private readonly service: ReportService) {}

  customerBalances = (_req: Request, res: Response): void => {
    const rows = this.service.customerBalances();
    res.json({ data: rows });
  };

  salesReport = (req: Request, res: Response): void => {
    const from = String(req.query['from'] ?? new Date().toISOString().slice(0, 10));
    const to = String(req.query['to'] ?? new Date().toISOString().slice(0, 10));
    const rows = this.service.salesReport(req.actor!.branchId, from, to);
    res.json({ data: rows });
  };

  stockOnHand = (req: Request, res: Response): void => {
    const rows = this.service.stockOnHand(req.actor!.branchId);
    res.json({ data: rows });
  };
}
