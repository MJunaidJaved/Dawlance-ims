import type { Request, Response } from 'express';
import type { ClosingService } from '../services/closing.service.js';
import type { AnalyticsService } from '../services/analytics.service.js';

export class ClosingController {
  constructor(
    private readonly service: ClosingService,
    private readonly analytics: AnalyticsService,
  ) {}

  /**
   * The operator supplies the opening float and the cash they counted. What the system says should
   * have come in and gone out is read from the database here, never taken from the client.
   */
  create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as { businessDate: string; openingCash: number; countedCash: number; explanation?: string };
    const position = await this.analytics.cashPosition(req.actor!.branchId, body.businessDate);
    const result = this.service.create({
      businessDate: body.businessDate,
      openingCash: body.openingCash,
      countedCash: body.countedCash,
      systemCashIn: position.cash_in,
      systemCashOut: position.cash_out,
      ...(body.explanation !== undefined ? { explanation: body.explanation } : {}),
    }, req.actor!);
    res.status(201).json({ data: result });
  };

  reopen = (req: Request, res: Response): void => {
    this.service.reopen(req.params['id']!, req.body, req.actor!);
    res.status(200).json({ data: { reopened: true } });
  };

  findById = (req: Request, res: Response): void => {
    const row = this.service.findById(req.params['id']!);
    res.json({ data: row });
  };
}
