import { Router } from 'express';
import type { UploadController } from '../controllers/upload.controller.js';
import type { RequestHandler } from 'express';

export function uploadRoutes(ctrl: UploadController, deviceAuth: RequestHandler): Router {
  const r = Router();
  r.get('/product-images', ctrl.getProductImages);
  r.use(deviceAuth);
  r.post('/', ctrl.upload);
  return r;
}
