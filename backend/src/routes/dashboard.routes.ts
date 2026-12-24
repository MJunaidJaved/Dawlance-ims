import { Router } from 'express';
import type { AnalyticsController } from '../controllers/analytics.controller.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

/** Dashboard lists. The KPI cards and charts come from `/api/analytics`; summary/today-sales serve browsers still on the previous build. */
export function dashboardRoutes(ctrl: AnalyticsController): Router {
  const r = Router();
  r.get('/summary', asyncRoute(ctrl.legacySummary));
  r.get('/today-sales', asyncRoute(ctrl.legacyTodaySales));
  r.get('/upcoming-dues', asyncRoute(ctrl.upcomingDues));
  r.get('/low-stock', asyncRoute(ctrl.lowStock));
  return r;
}
