import { Router } from 'express';
import type { BranchController } from '../controllers/branch.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function branchRoutes(ctrl: BranchController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('branch.manage'), ctrl.findAll);
  r.get('/:id', guard.require('branch.manage'), ctrl.findById);
  r.post('/', guard.require('branch.manage'), ctrl.create);
  return r;
}
