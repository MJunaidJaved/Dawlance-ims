import express, { Router } from 'express';
import type { BackupController } from '../controllers/backup.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

/** Owner-only (`setting.write`). The restore body is the raw database file. */
export function backupRoutes(ctrl: BackupController, guard: PermissionGuard): Router {
  const r = Router();
  const owner = guard.require('setting.write');
  r.get('/', owner, ctrl.status);
  r.post('/', owner, ctrl.create);
  r.get('/:name/download', owner, ctrl.download);
  r.post('/restore', owner, express.raw({ type: 'application/octet-stream', limit: '500mb' }), ctrl.restore);
  r.delete('/restore', owner, ctrl.cancelRestore);
  return r;
}
