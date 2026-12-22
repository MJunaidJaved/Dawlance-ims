import { Router } from 'express';
import type { SettingController } from '../controllers/setting.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';

export function settingRoutes(ctrl: SettingController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/resolve', guard.require('setting.read'), ctrl.resolve);
  r.post('/', guard.require('setting.write'), ctrl.set);
  return r;
}
