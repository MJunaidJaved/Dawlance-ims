import { Router } from 'express';
import type { SaleReturnController } from '../controllers/saleReturn.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { validate } from '../middlewares/validate.js';
import { createSaleReturnSchema } from '../validators/schemas.js';

export function saleReturnRoutes(ctrl: SaleReturnController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('sale_return.create'), validate(createSaleReturnSchema), ctrl.create);
  r.get('/:id', guard.require('sale.read'), ctrl.findById);
  return r;
}
