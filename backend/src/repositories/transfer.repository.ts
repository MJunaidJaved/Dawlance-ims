import { BaseRepository } from './base.repository.js';
import type { StockTransferRow, StockTransferItemRow } from '../models/transfer.model.js';

export class TransferRepository extends BaseRepository<StockTransferRow> {
  protected readonly table = 'stock_transfers';

  insert(row: StockTransferRow): void {
    this.stmt(
      `INSERT INTO stock_transfers (id, transfer_no, from_branch_id, to_branch_id,
       sent_at, sent_by, received_at, received_by, status, notes, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.transfer_no, row.from_branch_id, row.to_branch_id,
      row.sent_at, row.sent_by, row.received_at, row.received_by,
      row.status, row.notes, row.device_id, row.created_at,
    );
  }

  insertItem(row: StockTransferItemRow): void {
    this.stmt(
      `INSERT INTO stock_transfer_items (id, transfer_id, product_id, stock_unit_id, quantity)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(row.id, row.transfer_id, row.product_id, row.stock_unit_id, row.quantity);
  }

  findItemsByTransfer(transferId: string): StockTransferItemRow[] {
    return this.stmt(
      'SELECT * FROM stock_transfer_items WHERE transfer_id = ?',
    ).all(transferId) as StockTransferItemRow[];
  }

  updateStatus(id: string, status: 'received' | 'cancelled', receivedAt: string | null, receivedBy: string | null): void {
    this.stmt(
      'UPDATE stock_transfers SET status = ?, received_at = ?, received_by = ? WHERE id = ?',
    ).run(status, receivedAt, receivedBy, id);
  }

  list(branchId: string): TransferListRow[] {
    return this.stmt(
      `SELECT t.id, t.transfer_no, t.status, t.sent_at, t.received_at, t.notes,
              fb.name AS from_branch, tb.name AS to_branch,
              (SELECT COUNT(*) FROM stock_transfer_items ti WHERE ti.transfer_id = t.id) AS item_count
       FROM stock_transfers t
       LEFT JOIN branches fb ON fb.id = t.from_branch_id
       LEFT JOIN branches tb ON tb.id = t.to_branch_id
       WHERE t.from_branch_id = ? OR t.to_branch_id = ?
       ORDER BY t.created_at DESC`,
    ).all(branchId, branchId) as TransferListRow[];
  }
}

export interface TransferListRow {
  id: string; transfer_no: string; status: string;
  sent_at: string; received_at: string | null; notes: string | null;
  from_branch: string | null; to_branch: string | null; item_count: number;
}
