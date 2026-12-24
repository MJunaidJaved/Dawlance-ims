import { Router } from 'express';
import type { AnalyticsController } from '../controllers/analytics.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

/** Read-only reporting endpoints; all gated by `report.read`. */
export function analyticsRoutes(ctrl: AnalyticsController, guard: PermissionGuard): Router {
  const r = Router();
  const read = guard.require('report.read');
  r.get('/overview', read, asyncRoute(ctrl.overview));
  r.get('/snapshot', read, asyncRoute(ctrl.snapshot));
  r.get('/trends', read, asyncRoute(ctrl.trends));
  r.get('/breakdown', read, asyncRoute(ctrl.breakdown));
  r.get('/hourly', read, asyncRoute(ctrl.hourly));
  r.get('/collections', read, asyncRoute(ctrl.collections));
  r.get('/receivables', read, asyncRoute(ctrl.receivables));
  r.get('/pending-payments', read, asyncRoute(ctrl.pendingPayments));
  r.get('/stock-history', read, asyncRoute(ctrl.stockHistory));
  r.get('/stock-statement', read, asyncRoute(ctrl.stockStatement));
  r.get('/supplier-payables', read, asyncRoute(ctrl.supplierPayables));
  r.get('/closing-history', read, asyncRoute(ctrl.closingHistory));
  r.get('/sale-returns', read, asyncRoute(ctrl.saleReturns));
  r.get('/cash-position', guard.require('closing.create'), asyncRoute(ctrl.cashPosition));
  r.get('/audit-log', read, asyncRoute(ctrl.auditLog));
  return r;
}
