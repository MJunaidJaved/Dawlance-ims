import { Router } from 'express';
import type { DashboardController } from '../controllers/dashboard.controller.js';

export function dashboardRoutes(ctrl: DashboardController): Router {
  const r = Router();
  r.get('/summary', ctrl.summary);
  r.get('/today-sales', ctrl.todaySales);
  r.get('/upcoming-dues', ctrl.upcomingDues);
  r.get('/low-stock', ctrl.lowStock);
  return r;
}
