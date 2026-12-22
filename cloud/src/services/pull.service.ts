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
}

export class PullService {
  constructor(private readonly syncRepo: SyncRepository) {}

  async pull(cursor: string, deviceId: string, limit = 100): Promise<PullResult> {
    const { rows, data } = await this.syncRepo.getChangesSince(cursor, deviceId, limit);

    const result: PullResult = {
      rows: rows.map(r => ({
        tableName: r.table_name,
        recordId: r.record_id,
        operation: r.operation,
        payload: data[`${r.table_name}:${r.record_id}`] ?? {},
        serverSeq: Number(r.server_seq),
      })),
      nextCursor: rows.length > 0 ? String(rows[rows.length - 1]!.server_seq) : cursor,
    };

    return result;
  }
}
