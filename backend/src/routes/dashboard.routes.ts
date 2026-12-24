import { Router } from 'express';
import type { AnalyticsController } from '../controllers/analytics.controller.js';

/** Dashboard lists. The KPI cards and charts come from `/api/analytics`. */
export function dashboardRoutes(ctrl: AnalyticsController): Router {
  const r = Router();
  r.get('/upcoming-dues', ctrl.upcomingDues);
  r.get('/low-stock', ctrl.lowStock);
  return r;
}
