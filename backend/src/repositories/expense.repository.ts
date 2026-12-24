import type { DbDriver } from '../db/driver.js';
import { AsyncBaseRepository } from './asyncBase.repository.js';
import type { ExpenseCategoryTotal, ExpenseListRow, ExpenseRow } from '../models/expense.model.js';

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export class ExpenseRepository extends AsyncBaseRepository<ExpenseRow> {
  protected readonly table = 'expenses';

  async insert(row: ExpenseRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `INSERT INTO expenses (id, branch_id, expense_date, category, description, amount, paid_from_cash,
                             created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.branch_id, row.expense_date, row.category, row.description, row.amount,
        row.paid_from_cash, row.created_by, row.device_id, row.created_at],
    );
  }

  /** Returns false when the expense was already voided (another request got there first). */
  async markVoided(id: string, at: string, by: string, reason: string, driver: DbDriver = this.driver): Promise<boolean> {
    const { changes } = await driver.run(
      `UPDATE expenses SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ? AND voided_at IS NULL`,
      [at, by, reason, id],
    );
    return changes > 0;
  }

  async list(branchId: string, from: string, to: string, limit: number): Promise<ExpenseListRow[]> {
    const rows = await this.driver.all<ExpenseListRow>(
      `SELECT e.*, u.full_name AS created_by_name
       FROM expenses e LEFT JOIN users u ON u.id = e.created_by
       WHERE e.branch_id = ? AND e.expense_date BETWEEN ? AND ?
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT ?`,
      [branchId, from, to, limit],
    );
    return rows.map(r => ({ ...r, amount: num(r.amount), paid_from_cash: num(r.paid_from_cash) }));
  }

  async byCategory(branchId: string, from: string, to: string): Promise<ExpenseCategoryTotal[]> {
    const rows = await this.driver.all<ExpenseCategoryTotal>(
      `SELECT category, COUNT(*) AS entries, SUM(amount) AS amount
       FROM expenses
       WHERE branch_id = ? AND expense_date BETWEEN ? AND ? AND voided_at IS NULL
       GROUP BY category ORDER BY amount DESC`,
      [branchId, from, to],
    );
    return rows.map(r => ({ ...r, entries: num(r.entries), amount: num(r.amount) }));
  }

  async total(branchId: string, from: string, to: string): Promise<{ entries: number; amount: number }> {
    const row = await this.driver.get<{ entries: number; amount: number }>(
      `SELECT COUNT(*) AS entries, COALESCE(SUM(amount), 0) AS amount
       FROM expenses WHERE branch_id = ? AND expense_date BETWEEN ? AND ? AND voided_at IS NULL`,
      [branchId, from, to],
    );
    return { entries: num(row?.entries), amount: num(row?.amount) };
  }
}
