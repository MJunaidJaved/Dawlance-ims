import type { PgPool } from '../db/pool.js';
import type { SyncRepository } from '../repositories/sync.repository.js';
import { RowRejected } from '../repositories/sync.repository.js';
import type { ConflictService } from './conflict.service.js';
import type { Logger } from '../utils/logger.js';
import { isSynced, syncTableRank } from '@dawlance/shared';
import { noInvalidator, type CacheInvalidator } from '../cache/webCache.js';

export interface BatchRow {
  seq: number;
  tableName: string;
  recordId: string;
  operation: string;
  payload: Record<string, unknown>;
}

export type RowStatus = 'ok' | 'duplicate' | 'retry' | 'rejected';
export interface RowResult { seq: number; status: RowStatus; error?: string }
export interface PushResult { results: RowResult[]; applied: number; conflicts: number }

/** Postgres errors that mean "try again later" (a parent row may still be on its way, or the database was busy). */
const RETRYABLE = new Set(['23503', '40001', '40P01', '55P03', '57014', '53300', '08000', '08003', '08006']);

export class PushService {
  constructor(
    private readonly pool: PgPool,
    private readonly syncRepo: SyncRepository,
    private readonly conflictService: ConflictService,
    private readonly logger: Logger,
    private readonly webCache: CacheInvalidator = noInvalidator,
  ) {}

  /**
   * Applies a batch in ONE transaction, parents before children. Each row sits in its own savepoint, so one bad row
   * is answered individually instead of failing (or silently disappearing from) the whole batch. The reply says,
   * per row, whether the device may forget it. A repeated batch is harmless.
   */
  async applyBatch(batch: BatchRow[], deviceId: string): Promise<PushResult> {
    const ordered = [...batch].sort((a, b) => syncTableRank(a.tableName) - syncTableRank(b.tableName));
    const results = new Map<number, RowResult>();
    const stored: BatchRow[] = [];
    const receivedAt = new Date().toISOString();

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Tag this transaction's writes with the device so the change log does not echo them back to it.
      await client.query(`SELECT set_config('app.device_id', $1, true)`, [deviceId]);

      for (const row of ordered) {
        if (!isSynced(row.tableName)) {
          results.set(row.seq, { seq: row.seq, status: 'rejected', error: `Table ${row.tableName} is not synced` });
          continue;
        }
        await client.query('SAVEPOINT row_sp');
        try {
          const status = await this.syncRepo.applyRow(client, row.tableName, row.payload, receivedAt);
          await client.query('RELEASE SAVEPOINT row_sp');
          results.set(row.seq, { seq: row.seq, status });
          if (status === 'ok') stored.push(row);
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT row_sp');
          results.set(row.seq, this.classify(row.seq, err));
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.logger.warn(`Push batch failed as a whole, device will retry: ${(err as Error).message}`);
      return { results: batch.map(r => ({ seq: r.seq, status: 'retry' as const, error: 'The cloud could not save this batch' })), applied: 0, conflicts: 0 };
    } finally {
      client.release();
    }

    // Changes the web app did not make itself: tell its read cache to look at Postgres again.
    if (stored.length > 0) await this.webCache.bumpBranch();

    // Conflict checks run after the data is safely stored; a failing check must never undo or hide a stored record.
    let conflicts = 0;
    for (const row of stored) {
      try {
        conflicts += (await this.conflictService.runAll(row.tableName, row.recordId, deviceId)).length;
      } catch (err) {
        this.logger.warn(`Conflict check failed for ${row.tableName}/${row.recordId}: ${(err as Error).message}`);
      }
    }

    return { results: batch.map(r => results.get(r.seq) ?? { seq: r.seq, status: 'retry' as const }), applied: stored.length, conflicts };
  }

  private classify(seq: number, err: unknown): RowResult {
    const message = (err as Error).message;
    if (err instanceof RowRejected) return { seq, status: 'rejected', error: message };
    const code = (err as { code?: string }).code;
    if (code && RETRYABLE.has(code)) return { seq, status: 'retry', error: message };
    // Bad data, unknown column, a second record claiming a unique number: sending it again cannot succeed.
    if (code && /^(22|23|42)/.test(code)) return { seq, status: 'rejected', error: message };
    this.logger.warn(`Unclassified error for row ${seq}: ${message}`);
    return { seq, status: 'retry', error: message };
  }
}
