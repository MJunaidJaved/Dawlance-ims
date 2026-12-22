import { Router } from 'express';
import type { SaleController } from '../controllers/sale.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function saleRoutes(ctrl: SaleController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('sale.read'), ctrl.list);
  r.post('/', guard.require('sale.create'), ctrl.create);
  r.get('/:id', guard.require('sale.read'), ctrl.findById);
  return r;
}
