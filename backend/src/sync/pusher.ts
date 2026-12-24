import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

interface OutboxRow {
  seq: number;
  table_name: string;
  record_id: string;
  operation: string;
  payload: string;
  attempts: number;
}

type RowStatus = 'ok' | 'duplicate' | 'retry' | 'rejected';
interface RowResult { seq: number; status: RowStatus; error?: string }

export interface PushOutcome {
  pushed: number;
  retried: number;
  dead: number;
  /** The cloud no longer accepts this device's token; syncing must stop until it is re-registered. */
  deviceRejected: boolean;
  /** The cloud could not be reached or failed; nothing was lost, the rows stay queued. */
  unreachable: boolean;
}

/** Rows per request, and the most JSON we send in one request (Vercel/proxies cap request bodies around 4.5 MB). */
export const PUSH_MAX_ROWS = 100;
export const PUSH_MAX_BYTES = 1_000_000;
const MAX_BATCHES_PER_CYCLE = 10;
const REQUEST_TIMEOUT_MS = 30_000;

/** Wait before retrying a failing row: 30s, 1m, 2m ... capped at 1 hour, plus up to 10% jitter. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(30_000 * 2 ** Math.max(0, attempts), 3_600_000);
  return Math.round(base * (1 + random() * 0.1));
}

export class SyncPusher {
  constructor(
    private readonly db: Db,
    private readonly cloudUrl: string,
    private readonly deviceToken: string,
    private readonly logger: Logger,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Sends queued rows oldest first. A row leaves the queue ONLY when the cloud confirms it (stored, or already
   * stored). Anything else stays: temporary failures back off and retry; rows the cloud refuses for good are
   * parked as `dead` so they cannot block the ones behind them.
   */
  async push(): Promise<PushOutcome> {
    const out: PushOutcome = { pushed: 0, retried: 0, dead: 0, deviceRejected: false, unreachable: false };
    let rowLimit = PUSH_MAX_ROWS;

    for (let batchNo = 0; batchNo < MAX_BATCHES_PER_CYCLE; batchNo += 1) {
      const rows = this.nextBatch(rowLimit);
      if (rows.length === 0) return out;

      let res: Response;
      try {
        res = await this.fetchFn(`${this.cloudUrl}/sync/push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Token': this.deviceToken },
          body: JSON.stringify({
            batch: rows.map(r => ({ seq: r.seq, tableName: r.table_name, recordId: r.record_id, operation: r.operation, payload: JSON.parse(r.payload) })),
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        // Dropped connection or timeout: we cannot know whether the cloud stored the batch. Keep every row and
        // retry; the cloud treats a repeated row as a duplicate, so retrying is always safe.
        this.logger.warn(`Push network error: ${(err as Error).message}`);
        this.scheduleRetry(rows, (err as Error).message);
        out.retried += rows.length;
        out.unreachable = true;
        return out;
      }

      if (res.status === 401 || res.status === 403) {
        this.logger.warn(`Device token rejected by cloud (${res.status})`);
        out.deviceRejected = true;
        return out;
      }
      if (res.status === 413) {
        if (rows.length === 1) { this.markDead(rows, 'Record is too large for the cloud to accept'); out.dead += 1; continue; }
        rowLimit = Math.max(1, Math.floor(rows.length / 2)); // retry the same rows in smaller pieces
        continue;
      }
      if (!res.ok) {
        this.logger.warn(`Cloud push failed: ${res.status}`);
        this.scheduleRetry(rows, `Cloud returned ${res.status}`);
        out.retried += rows.length;
        out.unreachable = true;
        return out;
      }

      const results = await this.readResults(res, rows);
      if (!results) {
        this.scheduleRetry(rows, 'Unreadable reply from the cloud');
        out.retried += rows.length;
        out.unreachable = true;
        return out;
      }
      const tally = this.applyResults(rows, results);
      out.pushed += tally.pushed; out.retried += tally.retried; out.dead += tally.dead;
    }
    return out;
  }

  /** Oldest ready rows, capped by count and by total JSON size. */
  private nextBatch(limit: number): OutboxRow[] {
    const candidates = this.db.prepare(
      `SELECT seq, table_name, record_id, operation, payload, attempts FROM sync_outbox
       WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
       ORDER BY seq LIMIT ?`,
    ).all(new Date(this.now()).toISOString(), limit) as OutboxRow[];
    const picked: OutboxRow[] = [];
    let bytes = 0;
    for (const r of candidates) {
      bytes += r.payload.length;
      if (picked.length > 0 && bytes > PUSH_MAX_BYTES) break;
      picked.push(r);
    }
    return picked;
  }

  private async readResults(res: Response, rows: OutboxRow[]): Promise<RowResult[] | null> {
    try {
      const body = await res.json() as { data?: { results?: RowResult[] } };
      const results = body.data?.results;
      if (!Array.isArray(results)) return null;
      const known = new Set(rows.map(r => r.seq));
      return results.filter(r => known.has(r.seq));
    } catch {
      return null;
    }
  }

  private applyResults(rows: OutboxRow[], results: RowResult[]): { pushed: number; retried: number; dead: number } {
    const bySeq = new Map(results.map(r => [r.seq, r]));
    const tally = { pushed: 0, retried: 0, dead: 0 };
    const done: number[] = [];
    this.db.transaction(() => {
      for (const row of rows) {
        const r = bySeq.get(row.seq);
        if (r && (r.status === 'ok' || r.status === 'duplicate')) { done.push(row.seq); tally.pushed += 1; }
        else if (r && r.status === 'rejected') { this.markDead([row], r.error ?? 'Rejected by the cloud'); tally.dead += 1; }
        else { this.scheduleRetry([row], r?.error ?? 'No answer for this record'); tally.retried += 1; }
      }
      if (done.length > 0) this.db.prepare(`DELETE FROM sync_outbox WHERE seq IN (${done.map(() => '?').join(',')})`).run(...done);
    })();
    return tally;
  }

  private scheduleRetry(rows: OutboxRow[], error: string): void {
    const stmt = this.db.prepare('UPDATE sync_outbox SET attempts = attempts + 1, last_error = ?, next_attempt_at = ? WHERE seq = ?');
    this.db.transaction(() => {
      for (const r of rows) stmt.run(error.slice(0, 500), new Date(this.now() + backoffMs(r.attempts)).toISOString(), r.seq);
    })();
  }

  private markDead(rows: OutboxRow[], error: string): void {
    const stmt = this.db.prepare(`UPDATE sync_outbox SET status = 'dead', last_error = ? WHERE seq = ?`);
    for (const r of rows) stmt.run(error.slice(0, 500), r.seq);
  }
}
