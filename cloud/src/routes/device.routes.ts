import { Router } from 'express';
import type { DeviceController } from '../controllers/device.controller.js';

export function deviceRoutes(ctrl: DeviceController): Router {
  const r = Router();
  r.post('/register', ctrl.register);
  r.post('/revoke', ctrl.revoke);
  return r;
}
