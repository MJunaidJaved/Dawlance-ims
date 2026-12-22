import type { Request, Response } from 'express';
import type { PaymentService } from '../services/payment.service.js';
import type { PaymentRepository } from '../repositories/payment.repository.js';

export class PaymentController {
  constructor(
    private readonly service: PaymentService,
    private readonly paymentRepo: PaymentRepository,
  ) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const payment = this.service.findById(req.params['id']!);
    res.status(200).json({ data: payment });
  };

  list = (req: Request, res: Response): void => {
    const rows = this.paymentRepo.list(req.actor!.branchId);
    res.status(200).json({ data: rows });
  };
}
