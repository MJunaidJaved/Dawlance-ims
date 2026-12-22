import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

interface OutboxRow {
  seq: number;
  table_name: string;
  record_id: string;
  operation: string;
  payload: string;
}

export class SyncPusher {
  constructor(
    private readonly db: Db,
    private readonly cloudUrl: string,
    private readonly deviceToken: string,
    private readonly logger: Logger,
  ) {}

  async push(): Promise<{ pushed: number; failed: number }> {
    const rows = this.db.prepare(
      'SELECT * FROM sync_outbox ORDER BY seq LIMIT 100',
    ).all() as OutboxRow[];

    if (rows.length === 0) return { pushed: 0, failed: 0 };

    const batch = rows.map(r => ({
      tableName: r.table_name,
      recordId: r.record_id,
      operation: r.operation,
      payload: JSON.parse(r.payload),
    }));

    try {
      const res = await fetch(`${this.cloudUrl}/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Token': this.deviceToken,
        },
        body: JSON.stringify({ batch }),
      });

      if (res.status === 401) {
        this.logger.warn('Device token rejected by cloud (401)');
        return { pushed: 0, failed: rows.length };
      }

      if (!res.ok) {
        this.logger.warn(`Cloud push failed: ${res.status}`);
        this.incrementAttempts(rows);
        return { pushed: 0, failed: rows.length };
      }

      const seqs = rows.map(r => r.seq);
      this.deleteFromOutbox(seqs);
      return { pushed: rows.length, failed: 0 };
    } catch (err) {
      this.logger.warn(`Push network error: ${(err as Error).message}`);
      this.incrementAttempts(rows);
      return { pushed: 0, failed: rows.length };
    }
  }

  private deleteFromOutbox(seqs: number[]): void {
    const placeholders = seqs.map(() => '?').join(',');
    this.db.prepare(`DELETE FROM sync_outbox WHERE seq IN (${placeholders})`).run(...seqs);
  }

  private incrementAttempts(rows: OutboxRow[]): void {
    for (const r of rows) {
      this.db.prepare('UPDATE sync_outbox SET attempts = attempts + 1 WHERE seq = ?').run(r.seq);
    }
  }
}
