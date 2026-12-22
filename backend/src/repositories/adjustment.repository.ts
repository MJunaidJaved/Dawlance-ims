import { BaseRepository } from './base.repository.js';
import type { BalanceAdjustmentRow } from '../models/adjustment.model.js';
import type { Db } from '../db/connection.js';

export class AdjustmentRepository extends BaseRepository<BalanceAdjustmentRow> {
  protected readonly table = 'balance_adjustments';

  constructor(db: Db) {
    super(db);
  }

  insert(row: BalanceAdjustmentRow): void {
    this.stmt(
      `INSERT INTO balance_adjustments (id, customer_id, sale_id, plan_id, adjustment_type, amount,
       reason, approved_by, created_by, device_id, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.customer_id, row.sale_id, row.plan_id, row.adjustment_type,
      row.amount, row.reason, row.approved_by, row.created_by, row.device_id,
      row.created_at, row.server_received_at,
    );
  }

  findByCustomer(customerId: string): BalanceAdjustmentRow[] {
    return this.stmt('SELECT * FROM balance_adjustments WHERE customer_id = ?').all(customerId) as BalanceAdjustmentRow[];
  }
}
