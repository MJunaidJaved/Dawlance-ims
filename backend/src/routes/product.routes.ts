import { Router } from 'express';
import type { ProductController } from '../controllers/product.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

export function productRoutes(ctrl: ProductController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.requireAny('product.manage', 'sale.create', 'sale.read'), asyncRoute(ctrl.findAll));
  r.get('/by-category/:categoryId', guard.requireAny('product.manage', 'sale.create', 'sale.read'), asyncRoute(ctrl.findByCategory));
  r.get('/:id', guard.requireAny('product.manage', 'sale.create', 'sale.read'), asyncRoute(ctrl.findById));
  r.post('/', guard.require('product.manage'), asyncRoute(ctrl.create));
  r.put('/:id', guard.require('product.manage'), asyncRoute(ctrl.update));
  r.delete('/:id', guard.require('product.manage'), asyncRoute(ctrl.softDelete));
  return r;
}
