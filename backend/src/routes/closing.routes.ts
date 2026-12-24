import { Router } from 'express';
import type { ClosingController } from '../controllers/closing.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';
import { validate } from '../middlewares/validate.js';
import { createClosingSchema } from '../validators/schemas.js';

export function closingRoutes(ctrl: ClosingController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('closing.create'), validate(createClosingSchema), asyncRoute(ctrl.create));
  r.post('/:id/reopen', guard.require('closing.reopen'), ctrl.reopen);
  r.get('/:id', guard.require('closing.create'), ctrl.findById);
  return r;
}
