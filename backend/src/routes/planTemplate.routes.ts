import { Router } from 'express';
import type { PlanTemplateController } from '../controllers/planTemplate.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function planTemplateRoutes(ctrl: PlanTemplateController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('plan_template.manage'), ctrl.list);
  r.post('/', guard.require('plan_template.manage'), ctrl.create);
  r.put('/:id', guard.require('plan_template.manage'), ctrl.update);
  r.post('/defaults', guard.require('plan_template.manage'), ctrl.ensureDefaults);
  r.get('/:id', guard.require('plan_template.manage'), ctrl.findById);
  return r;
}
