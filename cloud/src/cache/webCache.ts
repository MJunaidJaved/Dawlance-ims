/**
 * Keeps the web app's Redis read cache honest. The web API clears its own cache whenever IT writes, but data
 * that arrives through this sync server (a sale made on the shop PC) never passes through the web API. After
 * such a batch is committed we bump the branch's cache version, so the next web read goes to Postgres.
 *
 * Same key and protocol as backend/src/cache (`ver:<branchId>` via the Upstash REST API); the two workspaces
 * cannot import each other, so this is a deliberately small copy. It never throws: a failed bump only means
 * the web cache expires on its own short TTL.
 */
export interface CacheInvalidator {
  bumpBranch(): Promise<void>;
}

const TIMEOUT_MS = 300;

export class UpstashInvalidator implements CacheInvalidator {
  private branchId: string | undefined;

  constructor(
    private readonly url: string,
    private readonly token: string,
    /** Reads the id of the (single) active branch; the web API resolves it the same way at start-up. */
    private readonly lookupBranchId: () => Promise<string | undefined>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async bumpBranch(): Promise<void> {
    try {
      this.branchId ??= await this.lookupBranchId();
      if (!this.branchId) return;
      await this.fetchFn(`${this.url.replace(/\/+$/, '')}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify([['INCR', `ver:${this.branchId}`]]),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Redis down or slow: the web cache's own 30 second expiry covers it.
    }
  }
}

export const noInvalidator: CacheInvalidator = { bumpBranch: async () => undefined };
