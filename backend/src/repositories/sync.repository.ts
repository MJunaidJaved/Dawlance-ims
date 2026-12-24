import type { Db } from '../db/connection.js';

export interface SyncConflictRow {
  id: string; conflict_type: string; table_name: string; details: string | null;
  status: string; detected_at: string;
}

/** Read-only view of the local sync bookkeeping tables. */
export class SyncRepository {
  constructor(private readonly db: Db) {}

  outboxCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get() as { c: number }).c;
  }

  failingOutboxCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM sync_outbox WHERE attempts > 0').get() as { c: number }).c;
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
