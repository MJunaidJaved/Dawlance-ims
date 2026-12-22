import type { Request, Response } from 'express';
import type { ReversalService } from '../services/reversal.service.js';

export class ReversalController {
  constructor(private readonly service: ReversalService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };
}
