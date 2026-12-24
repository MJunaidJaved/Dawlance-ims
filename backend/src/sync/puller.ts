import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

export interface PulledRow {
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
  serverSeq: number;
}

export interface PullOutcome {
  rows: PulledRow[];
  /** Where to resume. Saved only after the rows are safely applied (see SyncApplier.apply). */
  nextCursor: string;
  deviceRejected: boolean;
  unreachable: boolean;
}

const PAGE_SIZE = 200;
const MAX_PAGES_PER_CYCLE = 10;
const REQUEST_TIMEOUT_MS = 30_000;

export class SyncPuller {
  constructor(
    private readonly db: Db,
    private readonly cloudUrl: string,
    private readonly deviceToken: string,
    private readonly deviceId: string,
    private readonly logger: Logger,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  currentCursor(): string {
    const state = this.db.prepare('SELECT last_pull_cursor FROM sync_state WHERE device_id = ?').get(this.deviceId) as { last_pull_cursor: string | null } | undefined;
    return state?.last_pull_cursor ?? '0';
  }

  /**
   * Fetches changes made elsewhere (the web app, other devices), page by page, without saving the cursor:
   * if the app stops before the rows are applied, the next cycle simply fetches them again.
   */
  async pull(): Promise<PullOutcome> {
    const start = this.currentCursor();
    const out: PullOutcome = { rows: [], nextCursor: start, deviceRejected: false, unreachable: false };

    for (let page = 0; page < MAX_PAGES_PER_CYCLE; page += 1) {
      let res: Response;
      try {
        res = await this.fetchFn(`${this.cloudUrl}/sync/pull?cursor=${encodeURIComponent(out.nextCursor)}&limit=${PAGE_SIZE}`, {
          headers: { 'X-Device-Token': this.deviceToken },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        this.logger.warn(`Pull network error: ${(err as Error).message}`);
        out.unreachable = true;
        return out;
      }
      if (res.status === 401 || res.status === 403) { out.deviceRejected = true; return out; }
      if (!res.ok) { this.logger.warn(`Cloud pull failed: ${res.status}`); out.unreachable = true; return out; }

      const body = await res.json().catch(() => null) as { data?: { rows?: PulledRow[]; nextCursor?: string; hasMore?: boolean } } | null;
      const data = body?.data;
      if (!data || !Array.isArray(data.rows) || typeof data.nextCursor !== 'string') {
        this.logger.warn('Cloud pull returned an unexpected reply');
        out.unreachable = true;
        return out;
      }
      out.rows.push(...data.rows);
      out.nextCursor = data.nextCursor;
      if (!data.hasMore) break;
    }
    return out;
  }
}
