import { Router } from 'express';
import type { AdjustmentController } from '../controllers/adjustment.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function adjustmentRoutes(ctrl: AdjustmentController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('adjustment.create'), ctrl.create);
  r.get('/:id', guard.require('adjustment.create'), ctrl.findById);
  return r;
}
