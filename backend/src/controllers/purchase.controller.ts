import type { Request, Response } from 'express';
import type { PurchaseService } from '../services/purchase.service.js';

export class PurchaseController {
  constructor(private readonly service: PurchaseService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const purchase = this.service.findById(req.params['id']!);
    res.status(200).json({ data: purchase });
  };

  list = (req: Request, res: Response): void => {
    const rows = this.service.list(req.actor!.branchId);
    res.status(200).json({ data: rows });
  };
}
