import { Router } from 'express';
import type { SupplierController } from '../controllers/supplier.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function supplierRoutes(ctrl: SupplierController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('supplier.manage'), ctrl.findAll);
  r.get('/:id', guard.require('supplier.manage'), ctrl.findById);
  r.post('/', guard.require('supplier.manage'), ctrl.create);
  r.put('/:id', guard.require('supplier.manage'), ctrl.update);
  r.delete('/:id', guard.require('supplier.manage'), ctrl.softDelete);
  return r;
}
