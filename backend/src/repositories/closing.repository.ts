import { BaseRepository } from './base.repository.js';
import type { DayClosingRow } from '../models/closing.model.js';
import type { Db } from '../db/connection.js';

export class ClosingRepository extends BaseRepository<DayClosingRow> {
  protected readonly table = 'day_closings';

  constructor(db: Db) {
    super(db);
  }

  insert(row: DayClosingRow): void {
    this.stmt(
      `INSERT INTO day_closings (id, closing_no, branch_id, device_id, business_date,
       opening_cash, system_cash_in, system_cash_out, counted_cash, difference,
       explanation, closed_by, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.closing_no, row.branch_id, row.device_id, row.business_date,
      row.opening_cash, row.system_cash_in, row.system_cash_out, row.counted_cash,
      row.difference, row.explanation, row.closed_by, row.created_at,
      row.server_received_at,
    );
  }

  findByDeviceAndDate(deviceId: string, businessDate: string): DayClosingRow | undefined {
    return this.stmt(
      'SELECT * FROM day_closings WHERE device_id = ? AND business_date = ?',
    ).get(deviceId, businessDate) as DayClosingRow | undefined;
  }

  deleteById(id: string): void {
    this.stmt('DELETE FROM day_closings WHERE id = ?').run(id);
  }
}
