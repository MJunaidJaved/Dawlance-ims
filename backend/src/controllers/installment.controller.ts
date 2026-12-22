import type { Request, Response } from 'express';
import type { InstallmentService } from '../services/installment.service.js';

export class InstallmentController {
  constructor(private readonly service: InstallmentService) {}

  findPlanById = (req: Request, res: Response): void => {
    const plan = this.service.findPlanById(req.params['id']!);
    res.status(200).json({ data: plan });
  };

  list = (req: Request, res: Response): void => {
    const rows = this.service.listPlans(req.actor!.branchId);
    res.status(200).json({ data: rows });
  };

  listTemplates = (_req: Request, res: Response): void => {
    const rows = this.service.listTemplates();
    res.status(200).json({ data: rows });
  };
}
