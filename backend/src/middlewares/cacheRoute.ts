import type { RequestHandler } from 'express';
import type { ReadCache } from '../cache/readCache.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Path plus query parameters in a fixed order, so `?a=1&b=2` and `?b=2&a=1` share one entry. */
function keyOf(originalUrl: string): string {
  const url = new URL(originalUrl, 'http://local');
  url.searchParams.sort();
  return `${url.pathname}?${url.searchParams.toString()}`;
}

/**
 * Serves a GET route from the cache when a current copy exists; otherwise lets the real handler run
 * and stores its 200 response. Errors are never cached.
 *
 * Mount it AFTER the permission guard, so a user who may not read a report can never be served a copy
 * built for someone who may.
 */
export function cachedGet(cache: ReadCache, ttlSeconds: number): RequestHandler {
  return async (req, res, next) => {
    if (!cache.enabled || req.method !== 'GET' || !req.actor) { next(); return; }
    const branchId = req.actor.branchId;
    const key = keyOf(req.originalUrl);

    const found = await cache.lookup(branchId, key);
    if (found.hit) { res.json(found.value); return; }

    const send = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode !== 200) return send(body);
      // Store before answering: on serverless the function may freeze as soon as the response ends.
      // A failed store must never stop the answer from being sent.
      cache.store(branchId, found.version, key, ttlSeconds, body).catch(() => undefined).then(() => { send(body); });
      return res;
    }) as typeof res.json;
    next();
  };
}

/**
 * After any successful write, invalidate the branch's cached reads BEFORE the client sees success,
 * so the refetch that response triggers can never be served an older copy.
 */
export function invalidateOnWrite(cache: ReadCache): RequestHandler {
  return (req, res, next) => {
    if (!cache.enabled || SAFE_METHODS.has(req.method) || !req.actor) { next(); return; }
    const branchId = req.actor.branchId;
    const send = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 400) return send(body);
      cache.bump(branchId).catch(() => undefined).then(() => { send(body); });
      return res;
    }) as typeof res.json;
    next();
  };
}
