import { Router } from 'express';
import type { RepossessionController } from '../controllers/repossession.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function repossessionRoutes(ctrl: RepossessionController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('repossession.create'), ctrl.create);
  r.get('/:id', guard.require('repossession.create'), ctrl.findById);
  return r;
}
