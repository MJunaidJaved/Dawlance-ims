import type { SyncRepository } from '../repositories/sync.repository.js';
import type { ConflictService } from './conflict.service.js';
import type { Logger } from '../utils/logger.js';
import { isSynced } from '@dawlance/shared';

export interface BatchRow {
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
}

export interface PushResult {
  applied: number;
  skipped: number;
  conflicts: number;
}

export class PushService {
  constructor(
    private readonly syncRepo: SyncRepository,
    private readonly conflictService: ConflictService,
    private readonly logger: Logger,
  ) {}

  async applyBatch(batch: BatchRow[], deviceId: string): Promise<PushResult> {
    let applied = 0;
    let skipped = 0;
    let conflicts = 0;
    const receivedAt = new Date().toISOString();

    for (const row of batch) {
      try {
        if (!isSynced(row.tableName)) {
          skipped++;
          continue;
        }

        const result = await this.syncRepo.upsertRow(row.tableName, row.payload, deviceId, receivedAt);

        if (result.applied) {
          applied++;
          const found = await this.conflictService.runAll(row.tableName, row.recordId, deviceId);
          conflicts += found.length;
        } else {
          skipped++;
        }
      } catch (err) {
        this.logger.warn(`Skipping row ${row.tableName}/${row.recordId}: ${(err as Error).message}`);
        skipped++;
      }
    }

    return { applied, skipped, conflicts };
  }
}
