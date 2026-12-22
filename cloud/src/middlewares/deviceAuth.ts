import type { Request, Response, NextFunction } from 'express';
import type { DeviceService } from '../services/device.service.js';

declare global {
  namespace Express {
    interface Request {
      deviceId?: string;
    }
  }
}

export function buildDeviceAuth(deviceService: DeviceService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = req.headers['x-device-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: { code: 'AUTH_ERROR', message: 'Missing device token' } });
      return;
    }

    try {
      const { deviceId } = await deviceService.verify(token);
      req.deviceId = deviceId;
      next();
    } catch {
      res.status(401).json({ error: { code: 'AUTH_ERROR', message: 'Invalid or revoked device token' } });
    }
  };
}
