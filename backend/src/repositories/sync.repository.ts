import type { Db } from '../db/connection.js';

export interface SyncConflictRow {
  id: string; conflict_type: string; table_name: string; details: string | null;
  status: string; detected_at: string;
}

/** Read-only view of the local sync bookkeeping tables. */
export class SyncRepository {
  constructor(private readonly db: Db) {}

  outboxCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE status = 'pending'`).get() as { c: number }).c;
  }

  /** Waiting records that have failed at least once and will be retried. */
  failingOutboxCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE status = 'pending' AND attempts > 0`).get() as { c: number }).c;
  }

  /** Records the cloud refused for good. They need a person to look at them; they no longer block the queue. */
  deadOutboxCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE status = 'dead'`).get() as { c: number }).c;
  }

  /** Records received from the cloud that could not be stored yet (their parent has not arrived). */
  parkedCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM sync_parked').get() as { c: number }).c;
  }

  openConflictCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS c FROM sync_conflicts WHERE status = 'open'`).get() as { c: number }).c;
  }

  lastPushAt(): string | null {
    const r = this.db.prepare('SELECT MAX(last_push_at) AS t FROM sync_state').get() as { t: string | null };
    return r.t;
  }

  lastPullAt(): string | null {
    const r = this.db.prepare('SELECT MAX(last_pull_at) AS t FROM sync_state').get() as { t: string | null };
    return r.t;
  }

  openConflicts(limit: number): SyncConflictRow[] {
    return this.db.prepare(
      `SELECT id, conflict_type, table_name, details, status, detected_at
       FROM sync_conflicts WHERE status = 'open' ORDER BY detected_at DESC LIMIT ?`,
    ).all(limit) as SyncConflictRow[];
  }
}
