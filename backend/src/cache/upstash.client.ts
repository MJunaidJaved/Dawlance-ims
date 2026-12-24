/**
 * Minimal Upstash Redis REST client (no dependency, works on serverless: plain HTTPS, no sockets).
 *
 * Contract: it NEVER throws and never waits long. Any failure (timeout, network, bad status,
 * bad JSON) resolves to `null`/`false` so the caller falls back to the database. A sale or a
 * report must never fail or stall because Redis is down.
 */
export interface CacheClient {
  /** Run commands in one round trip. Resolves to one result per command, or null if the call failed. */
  pipeline(commands: ReadonlyArray<ReadonlyArray<string | number>>): Promise<Array<unknown> | null>;
}

/** Longest we wait for Redis before giving up and reading from the database instead. */
export const CACHE_TIMEOUT_MS = 300;

export class UpstashClient implements CacheClient {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly timeoutMs: number = CACHE_TIMEOUT_MS,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async pipeline(commands: ReadonlyArray<ReadonlyArray<string | number>>): Promise<Array<unknown> | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(`${this.url.replace(/\/+$/, '')}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands),
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      const body = await res.json() as Array<{ result?: unknown; error?: string }>;
      if (!Array.isArray(body) || body.length !== commands.length) return null;
      return body.map(r => (r.error ? null : (r.result ?? null)));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
