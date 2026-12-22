import { Router } from 'express';
import type { RoleController } from '../controllers/role.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function roleRoutes(ctrl: RoleController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('role.manage'), ctrl.findAll);
  r.get('/:id', guard.require('role.manage'), ctrl.findById);
  r.post('/', guard.require('role.manage'), ctrl.create);
  r.put('/:id', guard.require('role.manage'), ctrl.update);
  return r;
}
