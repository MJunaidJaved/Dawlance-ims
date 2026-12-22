import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

export interface PulledRow {
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
  serverSeq: number;
}

export class SyncPuller {
  constructor(
    private readonly db: Db,
    private readonly cloudUrl: string,
    private readonly deviceToken: string,
    private readonly deviceId: string,
    private readonly logger: Logger,
  ) {}

  async pull(): Promise<PulledRow[]> {
    const state = this.db.prepare(
      'SELECT last_pull_cursor FROM sync_state WHERE device_id = ?',
    ).get(this.deviceId) as { last_pull_cursor: string | null } | undefined;

    const cursor = state?.last_pull_cursor ?? '0';

    try {
      const res = await fetch(`${this.cloudUrl}/sync/pull?cursor=${cursor}&deviceId=${this.deviceId}`, {
        headers: { 'X-Device-Token': this.deviceToken },
      });

      if (res.status === 401) {
        this.logger.warn('Device token rejected by cloud on pull (401)');
        return [];
      }

      if (!res.ok) {
        this.logger.warn(`Cloud pull failed: ${res.status}`);
        return [];
      }

      const body = (await res.json()) as { rows: PulledRow[]; nextCursor: string };

      if (body.rows.length > 0) {
        this.db.prepare(
          `INSERT INTO sync_state (device_id, last_pull_cursor, last_pull_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(device_id) DO UPDATE SET last_pull_cursor = excluded.last_pull_cursor, last_pull_at = excluded.last_pull_at`,
        ).run(this.deviceId, body.nextCursor);
      }

      return body.rows;
    } catch (err) {
      this.logger.warn(`Pull network error: ${(err as Error).message}`);
      return [];
    }
  }
}
