import { Router } from 'express';
import type { InstallmentController } from '../controllers/installment.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function installmentRoutes(ctrl: InstallmentController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/templates', guard.require('installment.read'), ctrl.listTemplates);
  r.get('/', guard.require('installment.read'), ctrl.list);
  r.get('/:id', guard.require('installment.read'), ctrl.findPlanById);
  return r;
}
