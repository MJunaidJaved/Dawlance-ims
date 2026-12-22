import type { Request, Response } from 'express';
import type { UserService } from '../services/user.service.js';

export class UserController {
  constructor(private readonly service: UserService) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body);
    res.status(201).json({ data: result });
  };

  findAll = (_req: Request, res: Response): void => {
    const users = this.service.findAll();
    res.status(200).json({ data: users });
  };

  findById = (req: Request, res: Response): void => {
    const user = this.service.findById(req.params['id']!);
    res.status(200).json({ data: user });
  };
}
