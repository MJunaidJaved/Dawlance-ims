import { Router } from 'express';
import type { InventoryController } from '../controllers/inventory.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function inventoryRoutes(ctrl: InventoryController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/stock', guard.require('inventory.read'), ctrl.stockOnHand);
  return r;
}
