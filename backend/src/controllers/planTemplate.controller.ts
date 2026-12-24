import type { Request, Response } from 'express';
import type { PlanTemplateService } from '../services/planTemplate.service.js';

export class PlanTemplateController {
  constructor(private readonly service: PlanTemplateService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  update = (req: Request, res: Response): void => {
    this.service.update(req.params['id']!, req.body, req.actor!);
    res.status(200).json({ data: { ok: true } });
  };

  findById = (req: Request, res: Response): void => {
    const tmpl = this.service.findById(req.params['id']!);
    res.status(200).json({ data: tmpl });
  };

  list = (_req: Request, res: Response): void => {
    res.status(200).json({ data: this.service.listActive() });
  };

  ensureDefaults = (req: Request, res: Response): void => {
    res.status(201).json({ data: this.service.ensureDefaults(req.actor!) });
  };
}
