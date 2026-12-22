import type { Request, Response } from 'express';
import type { DeviceService } from '../services/device.service.js';

export class DeviceController {
  constructor(private readonly service: DeviceService) {}

  register = (req: Request, res: Response): void => {
    const { branchId, code, name } = req.body as {
      branchId: string; code: string; name: string;
    };
    const result = this.service.register(branchId, code, name, req.actor!.userId);
    res.status(201).json({ data: result });
  };

  revoke = (req: Request, res: Response): void => {
    this.service.revoke(req.params['id']!);
    res.status(200).json({ data: { status: 'ok' } });
  };

  findById = (req: Request, res: Response): void => {
    const device = this.service.findById(req.params['id']!);
    res.status(200).json({ data: device });
  };
}
