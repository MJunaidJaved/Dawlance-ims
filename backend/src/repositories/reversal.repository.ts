import { BaseRepository } from './base.repository.js';
import type { ReversalRow } from '../models/reversal.model.js';
import type { Db } from '../db/connection.js';

export class ReversalRepository extends BaseRepository<ReversalRow> {
  protected readonly table = 'reversals';

  constructor(db: Db) {
    super(db);
  }

  insert(row: ReversalRow): void {
    this.stmt(
      `INSERT INTO reversals (id, ref_type, ref_id, reason, approved_by, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.ref_type, row.ref_id, row.reason, row.approved_by,
      row.created_by, row.device_id, row.created_at,
    );
  }

  findByRef(refType: string, refId: string): ReversalRow | undefined {
    return this.stmt(
      'SELECT * FROM reversals WHERE ref_type = ? AND ref_id = ?',
    ).get(refType, refId) as ReversalRow | undefined;
  }
}
