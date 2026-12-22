import { Router } from 'express';
import type { CategoryController } from '../controllers/category.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

export function categoryRoutes(ctrl: CategoryController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.requireAny('category.manage', 'sale.create', 'sale.read'), asyncRoute(ctrl.findAll));
  r.get('/:id', guard.requireAny('category.manage', 'sale.create', 'sale.read'), asyncRoute(ctrl.findById));
  r.post('/', guard.require('category.manage'), asyncRoute(ctrl.create));
  r.put('/:id', guard.require('category.manage'), asyncRoute(ctrl.update));
  r.delete('/:id', guard.require('category.manage'), asyncRoute(ctrl.softDelete));
  return r;
}
