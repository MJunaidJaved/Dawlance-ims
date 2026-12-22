import type { SyncPusher } from './pusher.js';
import type { SyncPuller, PulledRow } from './puller.js';
import type { SyncApplier } from './applier.js';
import type { AttachmentUploader } from './attachmentUploader.js';
import type { Logger } from '../utils/logger.js';

export class SyncScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly pusher: SyncPusher,
    private readonly puller: SyncPuller,
    private readonly applier: SyncApplier,
    private readonly uploader: AttachmentUploader,
    private readonly logger: Logger,
    private readonly intervalMs: number = 30_000,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.cycle(), this.intervalMs);
    this.logger.info(`Sync scheduler started (every ${this.intervalMs}ms)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger.info('Sync scheduler stopped');
    }
  }

  async cycle(): Promise<void> {
    try {
      await this.pusher.push();
      const rows = await this.puller.pull();
      if (rows.length > 0) {
        this.applier.apply(rows.map(r => ({
          tableName: r.tableName,
          recordId: r.recordId,
          operation: r.operation,
          payload: r.payload,
        })));
      }
      await this.uploader.uploadPending();
    } catch (err) {
      this.logger.warn(`Sync cycle error: ${(err as Error).message}`);
    }
  }
}
