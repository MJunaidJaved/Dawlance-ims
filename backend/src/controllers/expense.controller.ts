import type { Request, Response } from 'express';
import type { ExpenseService } from '../services/expense.service.js';
import { parseRange } from '../utils/dateRange.js';

export class ExpenseController {
  constructor(private readonly service: ExpenseService, private readonly today: () => string) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const b = req.body as { expenseDate: string; category: string; description?: string | null; amount: number; paidFromCash: boolean };
    const result = await this.service.create(b, req.actor!);
    res.status(201).json({ data: result });
  };

  void = async (req: Request, res: Response): Promise<void> => {
    await this.service.void(req.params['id']!, (req.body as { reason: string }).reason, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  report = async (req: Request, res: Response): Promise<void> => {
    const { from, to } = parseRange(req.query['from'], req.query['to'], this.today());
    res.status(200).json({ data: await this.service.report(req.actor!.branchId, from, to) });
  };
}
