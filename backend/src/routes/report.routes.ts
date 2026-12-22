import { Router } from 'express';
import type { ReportController } from '../controllers/report.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function reportRoutes(ctrl: ReportController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/customer-balances', guard.require('report.read'), ctrl.customerBalances);
  r.get('/sales', guard.require('report.read'), ctrl.salesReport);
  r.get('/stock-on-hand', guard.require('report.read'), ctrl.stockOnHand);
  return r;
}
