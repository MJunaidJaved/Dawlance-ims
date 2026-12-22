import { BaseRepository } from './base.repository.js';
import type { RepossessionRow } from '../models/repossession.model.js';
import type { Db } from '../db/connection.js';

export class RepossessionRepository extends BaseRepository<RepossessionRow> {
  protected readonly table = 'repossessions';

  constructor(db: Db) {
    super(db);
  }

  insert(row: RepossessionRow): void {
    this.stmt(
      `INSERT INTO repossessions (id, sale_id, plan_id, stock_unit_id, repossessed_on,
       condition_notes, assessed_value, total_paid_so_far, outcome, outcome_amount,
       approved_by, created_by, device_id, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.sale_id, row.plan_id, row.stock_unit_id, row.repossessed_on,
      row.condition_notes, row.assessed_value, row.total_paid_so_far, row.outcome,
      row.outcome_amount, row.approved_by, row.created_by, row.device_id,
      row.created_at, row.server_received_at,
    );
  }
}
