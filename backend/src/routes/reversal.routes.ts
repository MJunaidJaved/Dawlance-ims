import { Router } from 'express';
import type { ReversalController } from '../controllers/reversal.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function reversalRoutes(ctrl: ReversalController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('reversal.create'), ctrl.create);
  return r;
}
