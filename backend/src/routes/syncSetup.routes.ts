import { Router } from 'express';
import type { SyncSetupController } from '../controllers/syncSetup.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

/**
 * Connecting a brand-new PC happens before anyone can sign in (the PC's own users are replaced by the website's),
 * so status and connect are public. They are safe: connect needs a valid website login, refuses any PC that already
 * has business records, and the API only listens on 127.0.0.1.
 */
export function syncSetupPublicRoutes(ctrl: SyncSetupController): Router {
  const r = Router();
  r.get('/status', ctrl.status);
  r.post('/connect', asyncRoute(ctrl.connect));
  return r;
}

export function syncVerifyRoutes(ctrl: SyncSetupController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/verify', guard.require('report.read'), asyncRoute(ctrl.verify));
  r.post('/full', guard.require('setting.write'), asyncRoute(ctrl.fullSync));
  return r;
}
