import { Router } from 'express';
import type { PurchaseController } from '../controllers/purchase.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function purchaseRoutes(ctrl: PurchaseController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('purchase.read'), ctrl.list);
  r.post('/', guard.require('purchase.create'), ctrl.create);
  r.get('/:id', guard.require('purchase.read'), ctrl.findById);
  return r;
}
