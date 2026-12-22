import type { Request, Response } from 'express';
import type { SupplierService } from '../services/supplier.service.js';

export class SupplierController {
  constructor(private readonly service: SupplierService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  update = (req: Request, res: Response): void => {
    this.service.update(req.params['id']!, req.body, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  softDelete = (req: Request, res: Response): void => {
    this.service.softDelete(req.params['id']!, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  findAll = (_req: Request, res: Response): void => {
    res.status(200).json({ data: this.service.findAll() });
  };

  findById = (req: Request, res: Response): void => {
    res.status(200).json({ data: this.service.findById(req.params['id']!) });
  };
}
