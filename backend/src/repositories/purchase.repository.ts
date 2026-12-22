import { BaseRepository } from './base.repository.js';
import type { PurchaseRow, PurchaseItemRow } from '../models/purchase.model.js';
import type { Db } from '../db/connection.js';

export class PurchaseRepository extends BaseRepository<PurchaseRow> {
  protected readonly table = 'purchases';

  constructor(db: Db) {
    super(db);
  }

  insert(row: PurchaseRow): void {
    this.stmt(
      `INSERT INTO purchases (id, purchase_no, supplier_id, branch_id, supplier_invoice_no,
       purchase_date, total_amount, notes, import_batch_id, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.purchase_no, row.supplier_id, row.branch_id, row.supplier_invoice_no,
      row.purchase_date, row.total_amount, row.notes, row.import_batch_id,
      row.created_by, row.device_id, row.created_at,
    );
  }

  insertItem(row: PurchaseItemRow): void {
    this.stmt(
      `INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost, line_total)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(row.id, row.purchase_id, row.product_id, row.quantity, row.unit_cost, row.line_total);
  }

  findItemsByPurchase(purchaseId: string): PurchaseItemRow[] {
    return this.stmt(
      'SELECT * FROM purchase_items WHERE purchase_id = ?',
    ).all(purchaseId) as PurchaseItemRow[];
  }

  list(branchId: string): PurchaseListRow[] {
    return this.stmt(
      `SELECT p.id, p.purchase_no, p.purchase_date, p.total_amount, p.notes,
              s.name AS supplier_name,
              (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
       FROM purchases p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.branch_id = ?
       ORDER BY p.purchase_date DESC, p.created_at DESC`,
    ).all(branchId) as PurchaseListRow[];
  }
}

export interface PurchaseListRow {
  id: string; purchase_no: string; purchase_date: string; total_amount: number;
  notes: string | null; supplier_name: string | null; item_count: number;
}
