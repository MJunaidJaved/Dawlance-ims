import { Router } from 'express';
import type { SyncController } from '../controllers/sync.controller.js';
import type { RequestHandler } from 'express';

export function syncRoutes(ctrl: SyncController, deviceAuth: RequestHandler): Router {
  const r = Router();
  r.use(deviceAuth);
  r.post('/push', ctrl.push);
  r.get('/pull', ctrl.pull);
  return r;
}
