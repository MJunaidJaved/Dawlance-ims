import { Router } from 'express';
import type { TransferController } from '../controllers/transfer.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function transferRoutes(ctrl: TransferController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('transfer.create'), ctrl.list);
  r.post('/', guard.require('transfer.create'), ctrl.send);
  r.post('/:id/receive', guard.require('transfer.receive'), ctrl.receive);
  return r;
}
