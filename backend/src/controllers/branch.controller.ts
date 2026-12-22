import type { Request, Response } from 'express';
import type { BranchService } from '../services/branch.service.js';

export class BranchController {
  constructor(private readonly service: BranchService) {}

  create = (req: Request, res: Response): void => {
    const { code, name, phone, address } = req.body as {
      code: string; name: string; phone?: string; address?: string;
    };
    const result = this.service.create(code, name, phone, address);
    res.status(201).json({ data: result });
  };

  findAll = (_req: Request, res: Response): void => {
    const branches = this.service.findAll();
    res.status(200).json({ data: branches });
  };

  findById = (req: Request, res: Response): void => {
    const branch = this.service.findById(req.params['id']!);
    res.status(200).json({ data: branch });
  };
}
