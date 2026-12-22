import { BaseRepository } from './base.repository.js';
import type { CustomerRow } from '../models/customer.model.js';
import type { Db } from '../db/connection.js';

export class CustomerRepository extends BaseRepository<CustomerRow> {
  protected readonly table = 'customers';

  constructor(db: Db) {
    super(db);
  }

  insert(row: CustomerRow): void {
    this.stmt(
      `INSERT INTO customers (id, customer_code, full_name, father_or_husband, cnic, phone, phone_alt,
       address, work_address, occupation, monthly_income, credit_limit, status, notes,
       home_branch_id, import_batch_id, created_by, updated_by, device_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.customer_code, row.full_name, row.father_or_husband, row.cnic,
      row.phone, row.phone_alt, row.address, row.work_address, row.occupation,
      row.monthly_income, row.credit_limit, row.status, row.notes,
      row.home_branch_id, row.import_batch_id, row.created_by, row.updated_by,
      row.device_id, row.created_at, row.updated_at,
    );
  }

  update(id: string, fields: Partial<Pick<CustomerRow, 'full_name' | 'phone' | 'address' | 'status' | 'updated_by' | 'updated_at'>>): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(fields)) {
      sets.push(`${k} = ?`);
      vals.push(v);
    }
    if (sets.length === 0) return;
    vals.push(id);
    this.stmt(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }

  findByPhone(phone: string): CustomerRow | undefined {
    return this.stmt('SELECT * FROM customers WHERE phone = ? AND deleted_at IS NULL').get(phone) as CustomerRow | undefined;
  }

  search(q: string, limit: number): { id: string; full_name: string; phone: string; customer_code: string; balance: number }[] {
    const pattern = `%${q}%`;
    return this.stmt(
      `SELECT c.id, c.full_name, c.phone, c.customer_code, COALESCE(b.balance, 0) AS balance
       FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id
       WHERE c.deleted_at IS NULL
         AND (c.full_name LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ?)
       ORDER BY c.full_name
       LIMIT ?`,
    ).all(pattern, pattern, pattern, limit) as { id: string; full_name: string; phone: string; customer_code: string; balance: number }[];
  }

  listRecent(limit: number): { id: string; full_name: string; phone: string; customer_code: string; balance: number }[] {
    return this.stmt(
      `SELECT c.id, c.full_name, c.phone, c.customer_code, COALESCE(b.balance, 0) AS balance
       FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id
       WHERE c.deleted_at IS NULL
       ORDER BY c.created_at DESC
       LIMIT ?`,
    ).all(limit) as { id: string; full_name: string; phone: string; customer_code: string; balance: number }[];
  }

  listAll(): CustomerListRow[] {
    return this.stmt(
      `SELECT
         c.id, c.customer_code, c.full_name, c.phone, c.cnic,
         c.address, c.status, c.credit_limit, c.created_at,
         COALESCE(b.balance, 0) AS balance,
         (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id) AS total_purchases,
         (SELECT MAX(s.sale_date) FROM sales s WHERE s.customer_id = c.id) AS last_purchase_date,
         (SELECT COUNT(*) FROM installment_plans ip
            JOIN sales s2 ON s2.id = ip.sale_id
            WHERE s2.customer_id = c.id AND ip.status = 'active') AS active_installments,
         CASE WHEN EXISTS (
           SELECT 1 FROM installment_schedule isc
           JOIN installment_plans ip ON ip.id = isc.plan_id
           JOIN sales s3 ON s3.id = ip.sale_id
           WHERE s3.customer_id = c.id AND isc.due_date < DATE('now') AND ip.status = 'active'
         ) THEN 1 ELSE 0 END AS has_overdue
       FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id
       WHERE c.deleted_at IS NULL
       ORDER BY c.full_name`,
    ).all() as CustomerListRow[];
  }

  findByIdFull(id: string): (CustomerRow & { balance: number }) | undefined {
    return this.stmt(
      `SELECT c.*, COALESCE(b.balance, 0) AS balance
       FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id
       WHERE c.id = ? AND c.deleted_at IS NULL`,
    ).get(id) as (CustomerRow & { balance: number }) | undefined;
  }

  ledger(customerId: string): LedgerRow[] {
    const salesRows = this.stmt(
      `SELECT s.sale_date AS date, 'sale' AS entry_type, s.id AS ref_id,
              s.sale_no AS ref_no, s.sale_type,
              'Sale ' || s.sale_no AS description,
              s.total_payable AS debit, 0 AS credit
       FROM sales s
       WHERE s.customer_id = ?
         AND s.sale_type IN ('credit','installment')
         AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=s.id)
       ORDER BY s.sale_date, s.created_at`,
    ).all(customerId) as Omit<LedgerRow, 'running_balance'>[];

    const paymentRows = this.stmt(
      `SELECT p.received_at AS date, 'payment' AS entry_type, p.id AS ref_id,
              p.receipt_no AS ref_no, p.method AS sale_type,
              'Payment - ' || p.receipt_no AS description,
              0 AS debit, p.amount AS credit
       FROM v_effective_payments p
       WHERE p.customer_id = ?
         AND p.purpose NOT IN ('cash_sale','bank_installment_settlement')
       ORDER BY p.received_at`,
    ).all(customerId) as Omit<LedgerRow, 'running_balance'>[];

    const all = [...salesRows, ...paymentRows].sort((a, b) => a.date.localeCompare(b.date));

    let balance = 0;
    return all.map(row => {
      balance += row.debit - row.credit;
      return { ...row, running_balance: balance };
    });
  }
}

export interface CustomerListRow {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string;
  cnic: string | null;
  address: string | null;
  status: string;
  credit_limit: number | null;
  created_at: string;
  balance: number;
  total_purchases: number;
  last_purchase_date: string | null;
  active_installments: number;
  has_overdue: number;
}

export interface LedgerRow {
  date: string;
  entry_type: 'sale' | 'payment';
  ref_id: string;
  ref_no: string;
  sale_type: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
}
