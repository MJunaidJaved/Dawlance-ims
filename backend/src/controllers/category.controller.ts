import type { Request, Response } from 'express';
import type { CategoryService } from '../services/category.service.js';

export class CategoryController {
  constructor(private readonly service: CategoryService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  update = async (req: Request, res: Response): Promise<void> => {
    await this.service.update(req.params['id']!, req.body, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  softDelete = async (req: Request, res: Response): Promise<void> => {
    await this.service.softDelete(req.params['id']!, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  findAll = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ data: await this.service.findAll() });
  };

  findById = async (req: Request, res: Response): Promise<void> => {
    res.status(200).json({ data: await this.service.findById(req.params['id']!) });
  };
}
