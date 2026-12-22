import { Router } from 'express';
import type { AttachmentController } from '../controllers/attachment.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function attachmentRoutes(ctrl: AttachmentController, guard: PermissionGuard): Router {
  const r = Router();
  r.post('/', guard.require('customer.create'), ctrl.create);
  r.get('/:ownerType/:ownerId', guard.require('customer.read'), ctrl.findByOwner);
  return r;
}
