import { Router } from 'express';
import type { DataImportController } from '../controllers/dataImport.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function dataImportRoutes(ctrl: DataImportController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('import.run'), ctrl.createBatch);
  r.get('/:id', guard.require('import.run'), ctrl.findById);
  return r;
}
