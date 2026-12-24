import { BaseRepository } from './base.repository.js';
import type { SaleReturnRow, SaleReturnItemRow } from '../models/saleReturn.model.js';
import type { Db } from '../db/connection.js';

export class SaleReturnRepository extends BaseRepository<SaleReturnRow> {
  protected readonly table = 'sale_returns';

  constructor(db: Db) {
    super(db);
  }

  insert(row: SaleReturnRow): void {
    this.stmt(
      `INSERT INTO sale_returns (id, return_no, sale_id, return_date, reason, refund_amount,
       refund_method, approved_by, created_by, device_id, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.return_no, row.sale_id, row.return_date, row.reason, row.refund_amount,
      row.refund_method, row.approved_by, row.created_by, row.device_id,
      row.created_at, row.server_received_at,
    );
  }

  insertItem(row: SaleReturnItemRow): void {
    this.stmt(
      `INSERT INTO sale_return_items (id, return_id, sale_item_id, quantity, condition)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(row.id, row.return_id, row.sale_item_id, row.quantity, row.condition);
  }

  findBySale(saleId: string): SaleReturnRow[] {
    return this.stmt('SELECT * FROM sale_returns WHERE sale_id = ?').all(saleId) as SaleReturnRow[];
  }

  returnedQtyBySaleItem(saleItemId: string): number {
    const row = this.stmt(
      `SELECT COALESCE(SUM(ri.quantity), 0) AS total
       FROM sale_return_items ri
       JOIN sale_returns sr ON sr.id = ri.return_id
       WHERE ri.sale_item_id = ?`,
    ).get(saleItemId) as { total: number };
    return row.total;
  }
}
