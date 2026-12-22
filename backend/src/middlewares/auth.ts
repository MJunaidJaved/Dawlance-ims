import type { RequestHandler } from 'express';
import type { AuthService } from '../services/auth.service.js';
import { AuthError } from '../utils/AppError.js';

export function buildAuthMiddleware(authService: AuthService): RequestHandler {
  return (req, _res, next) => {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      next(new AuthError());
      return;
    }

    const actor = authService.validateSession(token);
    if (!actor) {
      next(new AuthError('SESSION_INVALID', 'Invalid or expired session'));
      return;
    }

    req.actor = actor;
    next();
  };
}
