import type { Request, Response } from 'express';
import type { ProductService } from '../services/product.service.js';

export class ProductController {
  constructor(private readonly service: ProductService) {}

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

  findAll = async (req: Request, res: Response): Promise<void> => {
    const q = req.query as Record<string, string | undefined>;
    const paged = q['page'] !== undefined || q['limit'] !== undefined;

    if (paged || q['include_stock'] === '1') {
      const page = q['page'] ? parseInt(q['page'], 10) : 1;
      const limit = q['limit'] ? parseInt(q['limit'], 10) : 50;
      res.status(200).json({
        data: await this.service.findPagedWithStock({
          branchId: req.actor!.branchId,
          page: isNaN(page) ? 1 : page,
          limit: isNaN(limit) ? 50 : limit,
          categoryId: q['category_id'] ?? undefined,
          search: q['search'] ?? undefined,
        }),
      });
    } else {
      res.status(200).json({ data: await this.service.findAll() });
    }
  };

  findById = async (req: Request, res: Response): Promise<void> => {
    if (req.query['include_stock'] === '1') {
      res.status(200).json({ data: await this.service.findByIdWithStock(req.params['id']!, req.actor!.branchId) });
    } else {
      res.status(200).json({ data: await this.service.findById(req.params['id']!) });
    }
  };

  findByCategory = async (req: Request, res: Response): Promise<void> => {
    res.status(200).json({ data: await this.service.findByCategory(req.params['categoryId']!) });
  };
}
