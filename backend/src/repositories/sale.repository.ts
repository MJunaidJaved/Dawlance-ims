import { BaseRepository } from './base.repository.js';
import type { SaleRow, SaleItemRow, SaleGuarantorRow } from '../models/sale.model.js';
import type { Db } from '../db/connection.js';

export class SaleRepository extends BaseRepository<SaleRow> {
  protected readonly table = 'sales';

  constructor(db: Db) {
    super(db);
  }

  insert(row: SaleRow): void {
    this.stmt(
      `INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id,
       subtotal_cash_price, discount_amount, discount_approved_by, markup_amount, total_payable,
       bank_name, bank_fee_amount, plan_template_id, is_opening_balance, import_batch_id,
       notes, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.sale_no, row.branch_id, row.customer_id, row.sale_type, row.sale_date,
      row.salesperson_id, row.subtotal_cash_price, row.discount_amount,
      row.discount_approved_by, row.markup_amount, row.total_payable,
      row.bank_name, row.bank_fee_amount, row.plan_template_id, row.is_opening_balance,
      row.import_batch_id, row.notes, row.created_by, row.device_id, row.created_at,
    );
  }

  insertItem(row: SaleItemRow): void {
    this.stmt(
      `INSERT INTO sale_items (id, sale_id, product_id, stock_unit_id, quantity,
       unit_cash_price, unit_sale_price, unit_cost, line_discount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.sale_id, row.product_id, row.stock_unit_id, row.quantity,
      row.unit_cash_price, row.unit_sale_price, row.unit_cost, row.line_discount, row.line_total,
    );
  }

  insertGuarantor(row: SaleGuarantorRow): void {
    this.stmt(
      `INSERT INTO sale_guarantors (sale_id, guarantor_id, relation) VALUES (?, ?, ?)`,
    ).run(row.sale_id, row.guarantor_id, row.relation);
  }

  findItemsBySale(saleId: string): SaleItemRow[] {
    return this.stmt('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as SaleItemRow[];
  }

  findByCustomer(customerId: string): SaleRow[] {
    return this.stmt(
      'SELECT * FROM sales WHERE customer_id = ? ORDER BY created_at DESC',
    ).all(customerId) as SaleRow[];
  }

  list(branchId: string, filters: { saleType?: string | undefined; period?: string | undefined; status?: string | undefined }): SaleListRow[] {
    let where = 'WHERE s.branch_id = ?';
    const params: unknown[] = [branchId];

    if (filters.saleType && filters.saleType !== 'all') {
      where += ' AND s.sale_type = ?';
      params.push(filters.saleType);
    }

    if (filters.period === 'today') {
      where += " AND s.sale_date = date('now')";
    } else if (filters.period === 'week') {
      where += " AND s.sale_date >= date('now', '-7 days')";
    } else if (filters.period === 'month') {
      where += " AND s.sale_date >= date('now', 'start of month')";
    }

    const sql = `
      SELECT
        s.id, s.sale_no, s.sale_type, s.sale_date, s.total_payable, s.created_at,
        c.full_name AS customer_name,
        COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS amount_paid,
        s.total_payable - COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS balance
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      ${where}
      ORDER BY s.created_at DESC
      LIMIT 500`;

    return this.stmt(sql).all(...params) as SaleListRow[];
  }
}

export interface SaleListRow {
  id: string;
  sale_no: string;
  sale_type: string;
  sale_date: string;
  total_payable: number;
  customer_name: string | null;
  amount_paid: number;
  balance: number;
  created_at: string;
}
