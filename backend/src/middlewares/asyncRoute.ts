import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Express 4 does not catch a rejected promise returned by a route handler —
 * an unhandled rejection, not a response. Wrap every async controller
 * method registered as a route with this so a thrown/rejected error still
 * reaches `buildErrorHandler` via `next(err)`.
 */
export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
