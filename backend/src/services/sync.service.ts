import type { SyncRepository } from '../repositories/sync.repository.js';
import type { SyncRuntime } from '../sync/runtime.js';
import { ConflictError } from '../utils/AppError.js';

export type Connection = 'not_configured' | 'online' | 'offline' | 'syncing';

/** Reports sync health and lets the owner trigger a cycle. `scheduler` is null when no cloud is configured. */
export class SyncService {
  constructor(
    private readonly repo: SyncRepository,
    private readonly runtime: SyncRuntime,
  ) {}

  private get scheduler() { return this.runtime.current; }

  status() {
    const st = this.scheduler?.state;
    const connection: Connection = !this.scheduler ? 'not_configured'
      : st?.running ? 'syncing'
      : st?.lastError ? 'offline'
      : 'online';
    return {
      connection,
      configured: this.scheduler !== null,
      outbox_count: this.repo.outboxCount(),
      failing_count: this.repo.failingOutboxCount(),
      dead_count: this.repo.deadOutboxCount(),
      parked_count: this.repo.parkedCount(),
      device_rejected: st?.deviceRejected ?? false,
      last_push: this.repo.lastPushAt(),
      last_pull: this.repo.lastPullAt(),
      last_error: st?.lastError ?? null,
      conflict_count: this.repo.openConflictCount(),
    };
  }

  conflicts() {
    return this.repo.openConflicts(200);
  }

  async forceSync() {
    if (!this.scheduler) {
      throw new ConflictError('SYNC_NOT_CONFIGURED', 'Cloud sync is not set up on this PC (CLOUD_URL and DEVICE_TOKEN are missing)');
    }
    await this.scheduler.cycle();
    return this.status();
  }
}
