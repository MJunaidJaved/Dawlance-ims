import type { Request, Response, NextFunction } from 'express';
import type { Logger } from '../utils/logger.js';
import { CloudError } from '../utils/AppError.js';

export function buildErrorHandler(logger: Logger) {
  return (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof CloudError) {
      logger.warn(`${err.code}: ${err.message}`);
      res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
      return;
    }

    logger.error(`Unhandled error: ${err.message}`);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
  };
}
