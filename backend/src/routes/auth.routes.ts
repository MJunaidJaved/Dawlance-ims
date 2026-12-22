import { Router } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';

export function authRoutes(ctrl: AuthController): Router {
  const r = Router();
  r.post('/login', asyncRoute(ctrl.login));
  r.post('/logout', ctrl.logout);
  return r;
}
