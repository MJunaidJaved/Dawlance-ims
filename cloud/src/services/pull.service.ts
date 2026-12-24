import type { SyncRepository } from '../repositories/sync.repository.js';

export interface PullResult {
  rows: Array<{
    tableName: string;
    recordId: string;
    operation: string;
    payload: Record<string, unknown>;
    serverSeq: number;
  }>;
  nextCursor: string;
  /** True when the page was full, so the device should ask again right away. */
  hasMore: boolean;
}

export class PullService {
  constructor(private readonly syncRepo: SyncRepository) {}

  async pull(cursor: string, deviceId: string, limit: number): Promise<PullResult> {
    const { log, data } = await this.syncRepo.getChangesSince(cursor, deviceId, limit);

    // A record changed several times in this page is sent once, in its latest state, at its latest position.
    const last = new Map<string, number>();
    log.forEach((l, i) => last.set(`${l.table_name}:${l.record_id}`, i));
    const rows: PullResult['rows'] = [];
    log.forEach((l, i) => {
      const key = `${l.table_name}:${l.record_id}`;
      const payload = data.get(key);
      if (last.get(key) !== i || !payload) return; // superseded, or the record no longer exists
      rows.push({ tableName: l.table_name, recordId: l.record_id, operation: l.operation, payload, serverSeq: Number(l.server_seq) });
    });

    return {
      rows,
      nextCursor: log.length > 0 ? String(log[log.length - 1]!.server_seq) : cursor,
      hasMore: log.length === limit,
    };
  }
}
