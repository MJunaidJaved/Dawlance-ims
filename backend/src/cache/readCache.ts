import type { CacheClient } from './upstash.client.js';

/** Result of a cache lookup. `version` must be passed back to `store` for the same request. */
export interface Lookup {
  readonly version: string;
  readonly hit: boolean;
  readonly value?: unknown;
}

/**
 * Read-through cache for money-adjacent reads.
 *
 * Correctness model (so a cached report can never outlive a write):
 *  - Each branch has a version counter. Every successful write bumps it (`bump`), which makes every
 *    entry stored under an older version unusable at once, with no key scanning.
 *  - An entry stores the version it was built under. It is served only if that still equals the
 *    current version, so a write that lands while a read is in flight can never leave stale data
 *    reachable.
 *  - The TTL is a safety net for changes made outside this API (the sync server writes to Postgres
 *    directly), so it is short for money data.
 *  - Redis holds disposable copies only; Postgres stays the source of truth.
 *  - If Redis is off, slow or down, lookups miss and the caller reads from Postgres.
 */
export class ReadCache {
  constructor(private readonly client: CacheClient | null) {}

  get enabled(): boolean {
    return this.client !== null;
  }

  private static versionKey(branchId: string): string {
    return `ver:${branchId}`;
  }

  private static entryKey(branchId: string, key: string): string {
    return `c:${branchId}:${key}`;
  }

  /** One round trip: read the branch version and the entry together. */
  async lookup(branchId: string, key: string): Promise<Lookup> {
    if (!this.client) return { version: '0', hit: false };
    const res = await this.client.pipeline([
      ['GET', ReadCache.versionKey(branchId)],
      ['GET', ReadCache.entryKey(branchId, key)],
    ]);
    if (res === null) return { version: '0', hit: false };
    const version = String(res[0] ?? 0);
    const raw = res[1];
    if (typeof raw === 'string') {
      try {
        const entry = JSON.parse(raw) as { v: string; b: unknown };
        if (entry.v === version) return { version, hit: true, value: entry.b };
      } catch {
        // corrupt entry: treat as a miss and overwrite it
      }
    }
    return { version, hit: false };
  }

  /** Save a freshly built value under the version it was read at. Failure to store is harmless. */
  async store(branchId: string, version: string, key: string, ttlSeconds: number, value: unknown): Promise<void> {
    if (!this.client) return;
    await this.client.pipeline([
      ['SET', ReadCache.entryKey(branchId, key), JSON.stringify({ v: version, b: value }), 'EX', ttlSeconds],
    ]);
  }

  /** Invalidate every cached read for the branch. Call after any successful write. */
  async bump(branchId: string): Promise<void> {
    if (!this.client) return;
    await this.client.pipeline([['INCR', ReadCache.versionKey(branchId)]]);
  }
}
