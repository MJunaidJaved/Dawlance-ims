import type { Request, Response } from 'express';
import type { SaleReturnService } from '../services/saleReturn.service.js';

export class SaleReturnController {
  constructor(private readonly service: SaleReturnService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const row = this.service.findById(req.params['id']!);
    res.json({ data: row });
  };
}
