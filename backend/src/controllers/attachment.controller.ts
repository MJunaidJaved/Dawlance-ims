import type { Request, Response } from 'express';
import type { AttachmentService } from '../services/attachment.service.js';

export class AttachmentController {
  constructor(private readonly service: AttachmentService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findByOwner = (req: Request, res: Response): void => {
    const rows = this.service.findByOwner(req.params['ownerType']!, req.params['ownerId']!);
    res.json({ data: rows });
  };
}
