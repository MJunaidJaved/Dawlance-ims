import { Router } from 'express';
import type { UserController } from '../controllers/user.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function userRoutes(ctrl: UserController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('user.manage'), ctrl.findAll);
  r.get('/:id', guard.require('user.manage'), ctrl.findById);
  r.post('/', guard.require('user.manage'), ctrl.create);
  return r;
}
