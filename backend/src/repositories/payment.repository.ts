import { BaseRepository } from './base.repository.js';
import type { PaymentRow } from '../models/payment.model.js';
import type { Db } from '../db/connection.js';

export class PaymentRepository extends BaseRepository<PaymentRow> {
  protected readonly table = 'payments';

  constructor(db: Db) {
    super(db);
  }

  insert(row: PaymentRow): void {
    this.stmt(
      `INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, plan_id,
       purpose, method, amount, payment_account_id, transaction_ref, payer_name, payer_number,
       needs_verification, received_by, collected_by, received_at, notes,
       is_opening_balance, import_batch_id, device_id, created_at, tendered_amount, change_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.receipt_no, row.branch_id, row.customer_id, row.sale_id, row.plan_id,
      row.purpose, row.method, row.amount, row.payment_account_id, row.transaction_ref,
      row.payer_name, row.payer_number, row.needs_verification, row.received_by,
      row.collected_by, row.received_at, row.notes, row.is_opening_balance,
      row.import_batch_id, row.device_id, row.created_at, row.tendered_amount, row.change_amount,
    );
  }

  findByTransactionRef(method: string, ref: string): PaymentRow | undefined {
    return this.stmt(
      'SELECT * FROM payments WHERE method = ? AND transaction_ref = ?',
    ).get(method, ref) as PaymentRow | undefined;
  }

  findBySale(saleId: string): PaymentRow[] {
    return this.stmt('SELECT * FROM payments WHERE sale_id = ?').all(saleId) as PaymentRow[];
  }

  findByCustomer(customerId: string): PaymentRow[] {
    return this.stmt('SELECT * FROM payments WHERE customer_id = ?').all(customerId) as PaymentRow[];
  }

  effectivePaidForSale(saleId: string): number {
    const row = this.stmt(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM v_effective_payments WHERE sale_id = ?',
    ).get(saleId) as { total: number };
    return row.total;
  }

  /** Still unpaid on an installment plan (scheduled minus verified payments); undefined if the plan is unknown. */
  planOutstanding(planId: string): number | undefined {
    const row = this.stmt(
      'SELECT COALESCE(total_scheduled, 0) - total_paid AS due FROM v_plan_balance WHERE plan_id = ?',
    ).get(planId) as { due: number } | undefined;
    return row?.due;
  }

  /** What the customer owes in total (credit + installment balance); undefined if the customer is unknown. */
  customerBalance(customerId: string): number | undefined {
    const row = this.stmt('SELECT balance FROM v_customer_balance WHERE customer_id = ?').get(customerId) as { balance: number } | undefined;
    return row?.balance;
  }

  list(branchId: string): PaymentListRow[] {
    return this.stmt(
      `SELECT p.id, p.receipt_no, p.method, p.amount, p.received_at,
        p.needs_verification, p.purpose,
        c.full_name AS customer_name,
        CASE WHEN p.needs_verification = 0 THEN 1
             WHEN EXISTS(SELECT 1 FROM payment_verifications pv WHERE pv.payment_id = p.id AND pv.status = 'verified') THEN 1
             ELSE 0 END AS verified
       FROM payments p
       LEFT JOIN customers c ON c.id = p.customer_id
       WHERE p.branch_id = ?
       ORDER BY p.created_at DESC
       LIMIT 500`,
    ).all(branchId) as PaymentListRow[];
  }
}

export interface PaymentListRow {
  id: string; receipt_no: string; customer_name: string | null; method: string;
  amount: number; received_at: string; needs_verification: number; verified: number;
  purpose: string;
}
