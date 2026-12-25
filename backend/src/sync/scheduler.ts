import type { SyncPusher } from './pusher.js';
import type { SyncPuller } from './puller.js';
import type { SyncApplier } from './applier.js';
import type { AttachmentUploader } from './attachmentUploader.js';
import type { Logger } from '../utils/logger.js';

export interface SyncState {
  running: boolean;
  lastOkAt: string | null;
  lastError: string | null;
  /** The cloud rejected this PC's token; the cycle stops until the token is replaced and the app restarted. */
  deviceRejected: boolean;
}

/** After a failed cycle wait longer (up to 5 minutes, with jitter) instead of hammering a cloud that is down. */
const BASE_INTERVAL_MS = 30_000;
const MAX_IDLE_BACKOFF_MS = 300_000;

export class SyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private running = false;
  private failures = 0;
  private lastOkAt: string | null = null;
  private lastError: string | null = null;
  private deviceRejected = false;

  constructor(
    private readonly pusher: SyncPusher,
    private readonly puller: SyncPuller,
    private readonly applier: SyncApplier,
    private readonly uploader: AttachmentUploader | null,
    private readonly logger: Logger,
    private readonly deviceId: string,
    private readonly intervalMs: number = BASE_INTERVAL_MS,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.logger.info(`Sync scheduler started (every ${this.intervalMs}ms)`);
    this.scheduleNext();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.logger.info('Sync scheduler stopped');
  }

  get state(): SyncState {
    return { running: this.running, lastOkAt: this.lastOkAt, lastError: this.lastError, deviceRejected: this.deviceRejected };
  }

  private scheduleNext(): void {
    if (this.stopped || this.deviceRejected) return;
    const backoff = Math.min(this.intervalMs * 2 ** this.failures, MAX_IDLE_BACKOFF_MS);
    const delay = Math.round(backoff * (1 + Math.random() * 0.2));
    this.timer = setTimeout(() => { void this.cycle().finally(() => this.scheduleNext()); }, delay);
    this.timer.unref();
  }

  /** One round: retry parked rows, send local changes, fetch remote changes, store them and move the cursor. */
  async cycle(): Promise<void> {
    if (this.running || this.deviceRejected) return; // a second click, or a timer firing mid-cycle, does nothing
    this.running = true;
    try {
      this.applier.retryParked();

      const pushed = await this.pusher.push();
      const pulled = await this.puller.pull();

      if (pulled.rows.length > 0 || pulled.nextCursor !== this.puller.currentCursor()) {
        this.applier.apply(pulled.rows, { deviceId: this.deviceId, value: pulled.nextCursor });
      }
      await this.uploader?.uploadPending();

      if (pushed.deviceRejected || pulled.deviceRejected) {
        this.deviceRejected = true;
        this.lastError = 'The cloud rejected this PC (device token revoked or wrong). Re-register this PC to resume syncing.';
        this.logger.error(this.lastError);
      } else if (pushed.unreachable || pulled.unreachable) {
        this.failures += 1;
        this.lastError = 'The cloud could not be reached. Changes are kept and will be sent automatically.';
      } else {
        this.failures = 0;
        this.lastOkAt = new Date().toISOString();
        this.lastError = null;
      }
    } catch (err) {
      this.failures += 1;
      this.lastError = (err as Error).message;
      this.logger.warn(`Sync cycle error: ${this.lastError}`);
    } finally {
      this.running = false;
    }
  }
}
