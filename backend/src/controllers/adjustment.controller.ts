import type { Request, Response } from 'express';
import type { AdjustmentService } from '../services/adjustment.service.js';

export class AdjustmentController {
  constructor(private readonly service: AdjustmentService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const row = this.service.findById(req.params['id']!);
    res.json({ data: row });
  };
}
