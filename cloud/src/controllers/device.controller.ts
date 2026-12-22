import type { Request, Response } from 'express';
import type { DeviceService } from '../services/device.service.js';

export class DeviceController {
  constructor(private readonly service: DeviceService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const { deviceId } = req.body as { deviceId: string };
    const result = await this.service.register(deviceId);
    res.status(201).json({ data: result });
  };

  revoke = async (req: Request, res: Response): Promise<void> => {
    const { deviceId } = req.body as { deviceId: string };
    await this.service.revoke(deviceId);
    res.status(200).json({ data: { revoked: true } });
  };
}
