import type { ErrorRequestHandler, Request } from 'express';
import { AppError } from '../utils/AppError.js';
import type { Logger } from '../utils/logger.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export function buildErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req: Request, res, _next) => {
    const requestId = (req.headers['x-request-id'] as string | undefined) ?? undefined;

    if (err instanceof AppError) {
      logger.warn('request_error', {
        requestId,
        code: err.code,
        status: err.status,
        path: req.path,
        method: req.method,
      });
      const body: ErrorBody = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
          ...(requestId ? { requestId } : {}),
        },
      };
      res.status(err.status).json(body);
      return;
    }

    const duplicateTxnRef = isSqliteUniqueOnTxnRef(err) || isPgUniqueOnTxnRef(err);
    if (duplicateTxnRef) {
      logger.warn('duplicate_transaction_ref', { requestId, path: req.path });
      res.status(409).json({
        error: {
          code: 'DUPLICATE_TRANSACTION_REF',
          message: 'A payment with this transaction reference already exists',
          ...(requestId ? { requestId } : {}),
        },
      } as ErrorBody);
      return;
    }

    logger.error('unhandled_error', {
      requestId,
      path: req.path,
      method: req.method,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        ...(requestId ? { requestId } : {}),
      },
    } as ErrorBody);
  };
}

function isSqliteUniqueOnTxnRef(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: string }).code;
  if (code !== 'SQLITE_CONSTRAINT_UNIQUE') return false;
  return err.message.includes('ux_payments_txn');
}

// Postgres unique_violation (23505); pg attaches the failed constraint's name.
function isPgUniqueOnTxnRef(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const e = err as { code?: string; constraint?: string };
  return e.code === '23505' && e.constraint === 'ux_payments_txn';
}
