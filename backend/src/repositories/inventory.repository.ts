import type { Db } from '../db/connection.js';
import type { StockUnitRow, StockMovementRow, StockOnHandRow, StockUnitStatus } from '../models/inventory.model.js';
import type { Statement } from 'better-sqlite3';

export class InventoryRepository {
  private readonly stmtCache = new Map<string, Statement>();

  constructor(private readonly db: Db) {}

  private stmt(sql: string): Statement {
    let s = this.stmtCache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.stmtCache.set(sql, s);
    }
    return s;
  }

  // ---- Stock units ----

  insertUnit(row: StockUnitRow): void {
    this.stmt(
      `INSERT INTO stock_units (id, product_id, serial_no, purchase_item_id, unit_cost,
       current_branch_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.product_id, row.serial_no, row.purchase_item_id,
      row.unit_cost, row.current_branch_id, row.status, row.created_at, row.updated_at,
    );
  }

  findUnitById(id: string): StockUnitRow | undefined {
    return this.stmt('SELECT * FROM stock_units WHERE id = ?').get(id) as StockUnitRow | undefined;
  }

  findUnitBySerial(productId: string, serialNo: string): StockUnitRow | undefined {
    return this.stmt(
      'SELECT * FROM stock_units WHERE product_id = ? AND serial_no = ?',
    ).get(productId, serialNo) as StockUnitRow | undefined;
  }

  updateUnitStatus(id: string, status: StockUnitStatus, branchId: string | null, updatedAt: string): void {
    this.stmt(
      'UPDATE stock_units SET status = ?, current_branch_id = ?, updated_at = ? WHERE id = ?',
    ).run(status, branchId, updatedAt, id);
  }

  // ---- Stock movements (append-only) ----

  insertMovement(row: StockMovementRow): void {
    this.stmt(
      `INSERT INTO stock_movements (id, branch_id, product_id, stock_unit_id, qty_change,
       movement_type, ref_type, ref_id, unit_cost, reason, approved_by, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.branch_id, row.product_id, row.stock_unit_id, row.qty_change,
      row.movement_type, row.ref_type, row.ref_id, row.unit_cost, row.reason,
      row.approved_by, row.created_by, row.device_id, row.created_at,
    );
  }

  // ---- Views ----

  stockOnHand(branchId: string, productId: string): number {
    const row = this.stmt(
      'SELECT qty_on_hand FROM v_stock_on_hand WHERE branch_id = ? AND product_id = ?',
    ).get(branchId, productId) as { qty_on_hand: number } | undefined;
    return row?.qty_on_hand ?? 0;
  }

  stockOnHandByBranch(branchId: string): StockOnHandRow[] {
    return this.stmt(
      'SELECT * FROM v_stock_on_hand WHERE branch_id = ?',
    ).all(branchId) as StockOnHandRow[];
  }

  stockOnHandWithDetails(branchId: string): Array<StockOnHandRow & { product_name: string; model_code: string; category_name: string; unit_cost: number; branch_name: string }> {
    return this.stmt(
      `SELECT
         s.branch_id, s.product_id, s.qty_on_hand,
         p.name AS product_name, p.model_code, p.cost_price AS unit_cost,
         COALESCE(cat.name, '') AS category_name,
         COALESCE(b.name, '') AS branch_name
       FROM v_stock_on_hand s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       LEFT JOIN branches b ON b.id = s.branch_id
       WHERE s.branch_id = ? AND p.deleted_at IS NULL
       ORDER BY p.name`,
    ).all(branchId) as Array<StockOnHandRow & { product_name: string; model_code: string; category_name: string; unit_cost: number; branch_name: string }>;
  }
}
