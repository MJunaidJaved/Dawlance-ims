import type { Request, Response } from 'express';
import type { DataImportService } from '../services/dataImport.service.js';

export class DataImportController {
  constructor(private readonly service: DataImportService) {}

  createBatch = (req: Request, res: Response): void => {
    const result = this.service.createBatch(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const row = this.service.findById(req.params['id']!);
    res.json({ data: row });
  };
}
