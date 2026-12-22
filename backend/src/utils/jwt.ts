import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Minimal signed, stateless session token (HMAC-SHA256, JWT-shaped:
 * header.payload.signature, base64url). Replaces the in-memory session
 * `Map` AuthService used to keep: that works on a single long-lived
 * desktop process, but breaks on Vercel, where a cold start shares no
 * memory with the previous request. A signed token needs no server-side
 * storage, so it works identically on the desktop and on any number of
 * serverless instances.
 *
 * Known Phase-1 limitation: logout cannot truly revoke a token before its
 * expiry (there is no server-side blocklist table yet) — logout only tells
 * the client to discard it. Session TTL is kept short enough that this is
 * an acceptable gap for the pilot; Phase 2 should add a revocation table
 * if that matters for the web deployment.
 */

const HEADER = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));

function base64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function signToken(payload: Record<string, unknown>, secret: string): string {
  const body = base64url(JSON.stringify(payload));
  const signature = sign(`${HEADER}.${body}`, secret);
  return `${HEADER}.${body}.${signature}`;
}

export function verifyToken<T>(token: string, secret: string): T | undefined {
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  const [header, body, signature] = parts as [string, string, string];

  const expected = sign(`${header}.${body}`, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;

  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return undefined;
  }
}
