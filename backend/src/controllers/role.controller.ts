import type { Request, Response } from 'express';
import type { RoleService } from '../services/role.service.js';

export class RoleController {
  constructor(private readonly service: RoleService) {}

  create = (req: Request, res: Response): void => {
    const { name, permissions } = req.body as { name: string; permissions: string[] };
    const result = this.service.create(name, permissions);
    res.status(201).json({ data: result });
  };

  update = (req: Request, res: Response): void => {
    const { name, permissions } = req.body as { name: string; permissions: string[] };
    this.service.update(req.params['id']!, name, permissions);
    res.status(200).json({ data: { status: 'ok' } });
  };

  findAll = (_req: Request, res: Response): void => {
    const roles = this.service.findAll();
    res.status(200).json({ data: roles });
  };

  findById = (req: Request, res: Response): void => {
    const role = this.service.findById(req.params['id']!);
    res.status(200).json({ data: role });
  };
}
