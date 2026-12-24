import { Router } from 'express';
import type { SyncController } from '../controllers/sync.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

export function syncRoutes(ctrl: SyncController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/status', guard.require('report.read'), ctrl.status);
  r.get('/conflicts', guard.require('report.read'), ctrl.conflicts);
  r.post('/force', guard.require('setting.write'), asyncRoute(ctrl.force));
  return r;
}
