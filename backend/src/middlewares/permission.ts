import type { RequestHandler } from 'express';
import { type Permission, isOwnerOnly } from '../auth/permissions.js';
import { AuthError, PermissionError } from '../utils/AppError.js';

export class PermissionGuard {
  require(permission: Permission): RequestHandler {
    return (req, _res, next) => {
      const actor = req.actor;
      if (!actor) { next(new AuthError()); return; }
      if (isOwnerOnly(permission) && !actor.isOwner) { next(new PermissionError(permission)); return; }
      if (!actor.permissions.includes(permission)) { next(new PermissionError(permission)); return; }
      next();
    };
  }

  requireAny(...permissions: Permission[]): RequestHandler {
    return (req, _res, next) => {
      const actor = req.actor;
      if (!actor) { next(new AuthError()); return; }
      const ok = permissions.some(p => actor.permissions.includes(p));
      if (!ok) { next(new PermissionError(permissions[0]!)); return; }
      next();
    };
  }
}
