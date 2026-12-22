import type { Request, Response } from 'express';
import type { ClosingService } from '../services/closing.service.js';

export class ClosingController {
  constructor(private readonly service: ClosingService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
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
