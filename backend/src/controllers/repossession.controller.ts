import type { Request, Response } from 'express';
import type { RepossessionService } from '../services/repossession.service.js';

export class RepossessionController {
  constructor(private readonly service: RepossessionService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const row = this.service.findById(req.params['id']!);
    res.json({ data: row });
  };
}
