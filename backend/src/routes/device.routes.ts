import { Router } from 'express';
import type { DeviceController } from '../controllers/device.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function deviceRoutes(ctrl: DeviceController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/:id', guard.require('device.manage'), ctrl.findById);
  r.post('/', guard.require('device.manage'), ctrl.register);
  r.post('/:id/revoke', guard.require('device.revoke'), ctrl.revoke);
  return r;
}
