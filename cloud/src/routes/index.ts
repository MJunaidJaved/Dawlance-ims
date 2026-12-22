import { Router } from 'express';
import type { DeviceController } from '../controllers/device.controller.js';
import type { SyncController } from '../controllers/sync.controller.js';
import type { UploadController } from '../controllers/upload.controller.js';
import type { RequestHandler } from 'express';
import { deviceRoutes } from './device.routes.js';
import { syncRoutes } from './sync.routes.js';
import { uploadRoutes } from './upload.routes.js';

export interface CloudRoutesDeps {
  readonly deviceCtrl: DeviceController;
  readonly syncCtrl: SyncController;
  readonly uploadCtrl: UploadController;
  readonly deviceAuth: RequestHandler;
}

export function buildCloudRoutes(deps: CloudRoutesDeps): Router {
  const api = Router();
  api.use('/devices', deviceRoutes(deps.deviceCtrl));
  api.use('/sync', syncRoutes(deps.syncCtrl, deps.deviceAuth));
  api.use('/upload', uploadRoutes(deps.uploadCtrl, deps.deviceAuth));
  return api;
}
