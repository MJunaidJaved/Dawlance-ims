import type { Request, Response } from 'express';
import type { GuarantorService } from '../services/guarantor.service.js';

export class GuarantorController {
  constructor(private readonly service: GuarantorService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const guarantor = this.service.findById(req.params['id']!);
    res.status(200).json({ data: guarantor });
  };
}
