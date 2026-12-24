import type { SyncPusher } from './pusher.js';
import type { SyncPuller } from './puller.js';
import type { SyncApplier } from './applier.js';
import type { AttachmentUploader } from './attachmentUploader.js';
import type { Logger } from '../utils/logger.js';

export class SyncScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastOkAt: string | null = null;
  private lastError: string | null = null;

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

  get state(): { running: boolean; lastOkAt: string | null; lastError: string | null } {
    return { running: this.running, lastOkAt: this.lastOkAt, lastError: this.lastError };
  }

  async cycle(): Promise<void> {
    if (this.running) return;
    this.running = true;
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
      this.lastOkAt = new Date().toISOString();
      this.lastError = null;
    } catch (err) {
      this.lastError = (err as Error).message;
      this.logger.warn(`Sync cycle error: ${this.lastError}`);
    } finally {
      this.running = false;
    }
  }
}
