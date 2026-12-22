import { Router } from 'express';
import type { SaleReturnController } from '../controllers/saleReturn.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function saleReturnRoutes(ctrl: SaleReturnController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('sale_return.create'), ctrl.create);
  r.get('/:id', guard.require('sale.read'), ctrl.findById);
  return r;
}
