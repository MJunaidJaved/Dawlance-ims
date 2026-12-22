import { Router } from 'express';
import type { GuarantorController } from '../controllers/guarantor.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function guarantorRoutes(ctrl: GuarantorController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('guarantor.manage'), ctrl.create);
  r.get('/:id', guard.require('guarantor.manage'), ctrl.findById);
  return r;
}
