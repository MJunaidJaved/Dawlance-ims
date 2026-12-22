import type { Request, Response, NextFunction } from 'express';

interface RateLimitStore {
  [key: string]: { count: number; resetAt: number };
}

export function rateLimit(maxRequests: number, windowMs: number) {
  const store: RateLimitStore = {};

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.deviceId ?? req.ip ?? 'unknown';
    const now = Date.now();
    const entry = store[key];

    if (!entry || now > entry.resetAt) {
      store[key] = { count: 1, resetAt: now + windowMs };
      next();
      return;
    }

    entry.count++;
    if (entry.count > maxRequests) {
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } });
      return;
    }

    next();
  };
}
