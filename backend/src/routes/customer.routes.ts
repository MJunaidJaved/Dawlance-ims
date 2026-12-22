import { Router } from 'express';
import type { CustomerController } from '../controllers/customer.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function customerRoutes(ctrl: CustomerController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('customer.read'), ctrl.search);
  r.post('/', guard.require('customer.create'), ctrl.create);
  r.get('/:id', guard.require('customer.read'), ctrl.findById);
  r.get('/:id/sales', guard.require('customer.read'), ctrl.getSales);
  r.get('/:id/payments', guard.require('customer.read'), ctrl.getPayments);
  r.get('/:id/ledger', guard.require('customer.read'), ctrl.getLedger);
  r.get('/:id/installments', guard.require('customer.read'), ctrl.getInstallments);
  return r;
}
