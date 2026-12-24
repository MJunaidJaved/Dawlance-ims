import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { DbDriver } from '../db/driver.js';
import type { AsyncUnitOfWork } from '../db/asyncTransaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/AppError.js';
import { createPurchaseSchema, validateBody } from '../validators/schemas.js';
import { addMoney, mulMoney, paisa, subMoney } from './money.js';
import { DEFAULT_PLANS, defaultPlanId } from '../data/default-plans.js';

interface Deps {
  readonly driver: DbDriver;
  readonly uow: AsyncUnitOfWork;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly guard: PermissionGuard;
}

const supplierSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(30).nullish(),
  address: z.string().trim().max(500).nullish(),
  openingBalance: z.number().int().nonnegative().max(2_000_000_000).optional(),
});

const paymentSchema = z.object({
  id: z.string().min(1).optional(),
  customerId: z.string().min(1).nullish(),
  saleId: z.string().min(1).nullish(),
  planId: z.string().min(1).nullish(),
  purpose: z.enum(['cash_sale', 'advance', 'installment', 'credit', 'late_fee', 'early_settlement', 'bank_installment_settlement']),
  method: z.enum(['cash', 'bank', 'jazzcash', 'easypaisa', 'bank_card']),
  amount: z.number().int().positive().max(2_000_000_000),
  paymentAccountId: z.string().min(1).nullish(),
  transactionRef: z.string().min(1).max(100).nullish(),
  payerName: z.string().max(200).nullish(),
  payerNumber: z.string().max(20).nullish(),
  notes: z.string().max(2000).nullish(),
}).superRefine((v, ctx) => {
  if (v.method !== 'cash' && !v.transactionRef) ctx.addIssue({ code: 'custom', message: 'Transaction reference required for non-cash payments', path: ['transactionRef'] });
});

const verifySchema = z.object({
  decision: z.enum(['verified', 'rejected']),
  reason: z.string().max(500).nullish(),
});

/** Postgres 'unique_violation': two identical requests raced and this one lost. */
const isDuplicateKey = (err: unknown): boolean => (err as { code?: string }).code === '23505';

/**
 * Money and stock writes for the web build (Postgres): suppliers, purchases (stock in), payments (with change) and
 * payment verification, plus the three plain reports. Same rules as the desktop services; each write is one
 * transaction holding the record, its stock movements and its audit row.
 */
export function webCoreRoutes(d: Deps): Router {
  const r = Router();
  const { driver, uow, ids, clock, guard } = d;

  // ── Suppliers ──
  r.get('/suppliers', guard.require('purchase.read'), asyncRoute(async (_req, res) => {
    res.json({ data: await driver.all('SELECT * FROM suppliers WHERE deleted_at IS NULL ORDER BY name') });
  }));
  r.post('/suppliers', guard.require('supplier.manage'), asyncRoute(async (req: Request, res: Response) => {
    const b = validateBody(supplierSchema, req.body);
    const id = ids.next();
    const now = clock.nowIso();
    await uow.run(async tx => {
      await tx.run(
        'INSERT INTO suppliers (id, name, phone, address, opening_balance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, b.name, b.phone ?? null, b.address ?? null, b.openingBalance ?? 0, now, now],
      );
      await tx.run(
        `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES (?, 'suppliers', ?, 'insert', ?, ?, ?, ?)`,
        [ids.next(), id, JSON.stringify({ name: b.name }), req.actor!.userId, req.actor!.deviceId, now],
      );
    });
    res.status(201).json({ data: { id } });
  }));

  // ── Purchases (stock coming in) ──
  r.get('/purchases', guard.require('purchase.read'), asyncRoute(async (req, res) => {
    res.json({ data: await driver.all(
      `SELECT pu.id, pu.purchase_no, pu.purchase_date, pu.total_amount, pu.supplier_invoice_no, pu.created_at, s.name AS supplier_name
       FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pu.branch_id = ? ORDER BY pu.purchase_date DESC, pu.created_at DESC LIMIT 500`, [req.actor!.branchId]) });
  }));
  r.post('/purchases', guard.require('purchase.create'), asyncRoute(async (req: Request, res: Response) => {
    const actor = req.actor!;
    const input = validateBody(createPurchaseSchema, req.body);
    const purchaseId = input.id ?? ids.next();
    const dup = await driver.get<{ id: string; purchase_no: string }>('SELECT id, purchase_no FROM purchases WHERE id = ?', [purchaseId]);
    if (dup) { res.status(201).json({ data: { id: dup.id, purchaseNo: dup.purchase_no } }); return; }
    for (const it of input.items) {
      if (it.serialNos && it.serialNos.length > 0 && it.serialNos.length !== it.quantity) {
        throw new ValidationError('SERIAL_COUNT_MISMATCH', `Expected ${it.quantity} serial numbers, got ${it.serialNos.length}`);
      }
    }
    let result: { id: string; purchaseNo: string };
    try {
    result = await uow.run(async tx => {
      const sup = await tx.get('SELECT id FROM suppliers WHERE id = ? AND deleted_at IS NULL', [input.supplierId]);
      if (!sup) throw new NotFoundError('Supplier', input.supplierId);
      const br = await tx.get<{ code: string }>('SELECT code FROM branches WHERE id = ?', [actor.branchId]);
      const dev = await tx.get<{ code: string }>('SELECT code FROM devices WHERE id = ?', [actor.deviceId]);
      if (!br || !dev) throw new ValidationError('NOT_CONFIGURED', 'This site has no branch or device set up yet');
      const seq = await tx.get<{ next_number: number }>(
        `INSERT INTO document_sequences (device_id, doc_type, next_number) VALUES (?, 'purchase', 1)
         ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1 RETURNING next_number`,
        [actor.deviceId]);
      const purchaseNo = `${br.code}-${dev.code}-P${Number(seq!.next_number).toString().padStart(6, '0')}`;
      const now = clock.nowIso();

      let total = paisa(0);
      const lines = input.items.map(it => {
        const lineTotal = mulMoney(paisa(it.unitCost), it.quantity);
        total = addMoney(total, lineTotal);
        return { it, lineTotal, id: ids.next() };
      });
      await tx.run(
        `INSERT INTO purchases (id, purchase_no, supplier_id, branch_id, supplier_invoice_no, purchase_date, total_amount, notes, created_by, device_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [purchaseId, purchaseNo, input.supplierId, actor.branchId, input.supplierInvoiceNo ?? null, input.purchaseDate, total, input.notes ?? null, actor.userId, actor.deviceId, now]);

      for (const { it, lineTotal, id } of lines) {
        const product = await tx.get('SELECT id FROM products WHERE id = ? AND deleted_at IS NULL', [it.productId]);
        if (!product) throw new NotFoundError('Product', it.productId);
        await tx.run('INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost, line_total) VALUES (?, ?, ?, ?, ?, ?)',
          [id, purchaseId, it.productId, it.quantity, it.unitCost, lineTotal]);
        const movement = (unitId: string | null, qty: number) => tx.run(
          `INSERT INTO stock_movements (id, branch_id, product_id, stock_unit_id, qty_change, movement_type, ref_type, ref_id, unit_cost, created_by, device_id, created_at)
           VALUES (?, ?, ?, ?, ?, 'purchase', 'purchase', ?, ?, ?, ?, ?)`,
          [ids.next(), actor.branchId, it.productId, unitId, qty, purchaseId, it.unitCost, actor.userId, actor.deviceId, now]);
        if (it.serialNos && it.serialNos.length > 0) {
          for (const sn of it.serialNos) {
            const unitId = ids.next();
            await tx.run(
              `INSERT INTO stock_units (id, product_id, serial_no, purchase_item_id, unit_cost, current_branch_id, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`, [unitId, it.productId, sn, id, it.unitCost, actor.branchId, now, now]);
            await movement(unitId, 1);
          }
        } else {
          await movement(null, it.quantity);
        }
        // last purchase cost is what profit reports use for new sales
        await tx.run('UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?', [it.unitCost, now, it.productId]);
      }
      await tx.run(
        `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES (?, 'purchases', ?, 'insert', ?, ?, ?, ?)`,
        [ids.next(), purchaseId, JSON.stringify({ purchase_no: purchaseNo, total_amount: total, items: lines.length }), actor.userId, actor.deviceId, now]);
      return { id: purchaseId, purchaseNo };
    });
    } catch (err) {
      // Same purchase sent twice at once: the winner already stored it, so answer exactly as the idempotency check does.
      const again = isDuplicateKey(err) ? await driver.get<{ id: string; purchase_no: string }>('SELECT id, purchase_no FROM purchases WHERE id = ?', [purchaseId]) : undefined;
      if (!again) throw err;
      result = { id: again.id, purchaseNo: again.purchase_no };
    }
    res.status(201).json({ data: result });
  }));

  // ── Payments (credit / installment collections, with change for cash) ──
  r.post('/payments', guard.require('payment.create'), asyncRoute(async (req: Request, res: Response) => {
    const actor = req.actor!;
    const input = validateBody(paymentSchema, req.body);
    const paymentId = input.id ?? ids.next();

    const existing = await driver.get<{ id: string; receipt_no: string; amount: number; tendered_amount: number | null; change_amount: number }>(
      'SELECT id, receipt_no, amount, tendered_amount, change_amount FROM payments WHERE id = ?', [paymentId]);
    if (existing) {
      res.status(201).json({ data: { id: existing.id, receiptNo: existing.receipt_no, applied: existing.amount, tendered: existing.tendered_amount ?? existing.amount, changeDue: existing.change_amount } });
      return;
    }
    if (input.transactionRef) {
      const same = await driver.get('SELECT id FROM payments WHERE method = ? AND transaction_ref = ?', [input.method, input.transactionRef]);
      if (same) throw new ConflictError('DUPLICATE_TRANSACTION_REF', `Transaction reference ${input.transactionRef} already used for method ${input.method}`);
    }

    let result: { id: string; receiptNo: string; applied: number; tendered: number; changeDue: number };
    try {
    result = await uow.run(async tx => {
      // What is still owed: the sale, else the plan, else the customer's credit balance.
      let due: number | undefined;
      if (input.saleId) {
        const sale = await tx.get<{ total_payable: number }>('SELECT total_payable FROM sales WHERE id = ?', [input.saleId]);
        if (!sale) throw new NotFoundError('Sale', input.saleId);
        const paid = await tx.get<{ s: number }>('SELECT COALESCE(SUM(amount), 0) AS s FROM v_effective_payments WHERE sale_id = ?', [input.saleId]);
        due = subMoney(paisa(sale.total_payable), paisa(Number(paid!.s)));
      } else if (input.planId && input.purpose !== 'late_fee') {
        const plan = await tx.get<{ due: number }>('SELECT COALESCE(total_scheduled, 0) - total_paid AS due FROM v_plan_balance WHERE plan_id = ?', [input.planId]);
        due = plan ? Number(plan.due) : undefined;
      } else if (input.customerId && input.purpose === 'credit') {
        const bal = await tx.get<{ balance: number }>('SELECT balance FROM v_customer_balance WHERE customer_id = ?', [input.customerId]);
        due = bal ? Number(bal.balance) : undefined;
      }

      let applied = paisa(input.amount);
      if (due !== undefined && input.amount > due) {
        if (input.method !== 'cash') throw new ValidationError('OVERPAYMENT', `Payment ${input.amount} exceeds the amount due ${due}. Online and card payments must be for the exact amount.`);
        if (due <= 0) throw new ValidationError('NOTHING_DUE', 'Nothing is owed on this account, so there is nothing to collect');
        applied = paisa(due);
      }
      const changeDue = subMoney(paisa(input.amount), applied);

      const br = await tx.get<{ code: string }>('SELECT code FROM branches WHERE id = ?', [actor.branchId]);
      const dev = await tx.get<{ code: string }>('SELECT code FROM devices WHERE id = ?', [actor.deviceId]);
      if (!br || !dev) throw new ValidationError('NOT_CONFIGURED', 'This site has no branch or device set up yet');
      const seq = await tx.get<{ next_number: number }>(
        `INSERT INTO document_sequences (device_id, doc_type, next_number) VALUES (?, 'receipt', 1)
         ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1 RETURNING next_number`, [actor.deviceId]);
      const receiptNo = `${br.code}-${dev.code}-R${Number(seq!.next_number).toString().padStart(6, '0')}`;
      const now = clock.nowIso();
      await tx.run(
        `INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, plan_id, purpose, method, amount, payment_account_id, transaction_ref,
           payer_name, payer_number, needs_verification, received_by, received_at, notes, device_id, created_at, tendered_amount, change_amount)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, receiptNo, actor.branchId, input.customerId ?? null, input.saleId ?? null, input.planId ?? null, input.purpose, input.method, applied,
         input.paymentAccountId ?? null, input.transactionRef ?? null, input.payerName ?? null, input.payerNumber ?? null, input.method === 'cash' ? 0 : 1,
         actor.userId, now, input.notes ?? null, actor.deviceId, now, input.method === 'cash' ? input.amount : null, changeDue]);
      await tx.run(
        `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES (?, 'payments', ?, 'insert', ?, ?, ?, ?)`,
        [ids.next(), paymentId, JSON.stringify({ receipt_no: receiptNo, amount: applied, tendered: input.amount, change: changeDue, method: input.method }), actor.userId, actor.deviceId, now]);
      return { id: paymentId, receiptNo, applied, tendered: input.amount, changeDue };
    });
    } catch (err) {
      const again = isDuplicateKey(err)
        ? await driver.get<{ id: string; receipt_no: string; amount: number; tendered_amount: number | null; change_amount: number }>('SELECT id, receipt_no, amount, tendered_amount, change_amount FROM payments WHERE id = ?', [paymentId])
        : undefined;
      if (!again) throw err;
      result = { id: again.id, receiptNo: again.receipt_no, applied: again.amount, tendered: again.tendered_amount ?? again.amount, changeDue: again.change_amount };
    }
    res.status(201).json({ data: result });
  }));

  r.post('/payments/:id/verify', guard.require('payment.verify'), asyncRoute(async (req: Request, res: Response) => {
    const actor = req.actor!;
    const body = validateBody(verifySchema, req.body);
    const paymentId = req.params['id']!;
    const payment = await driver.get<{ needs_verification: number }>('SELECT needs_verification FROM payments WHERE id = ?', [paymentId]);
    if (!payment) throw new NotFoundError('Payment', paymentId);
    if (!payment.needs_verification) throw new ValidationError('NOT_VERIFIABLE', 'Cash payments do not need verification');
    const id = ids.next();
    const now = clock.nowIso();
    await uow.run(async tx => {
      await tx.run('INSERT INTO payment_verifications (id, payment_id, decision, reason, decided_by, device_id, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, paymentId, body.decision, body.reason ?? null, actor.userId, actor.deviceId, now]);
      await tx.run(
        `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES (?, 'payment_verifications', ?, 'insert', ?, ?, ?, ?)`,
        [ids.next(), id, JSON.stringify({ payment_id: paymentId, decision: body.decision }), actor.userId, actor.deviceId, now]);
    });
    res.json({ data: { id } });
  }));

  // ── Standard starting plans (only when asked; adds the ones that are missing, never touches existing plans) ──
  r.post('/plan-templates/defaults', guard.require('plan_template.manage'), asyncRoute(async (req: Request, res: Response) => {
    const actor = req.actor!;
    const now = clock.nowIso();
    let created = 0;
    await uow.run(async tx => {
      for (const d of DEFAULT_PLANS) {
        const id = defaultPlanId(d.key);
        const r2 = await tx.run(
          `INSERT INTO plan_templates (id, name, sale_type, pricing_method, markup_value, installments_count, frequency, advance_type, advance_value,
             guarantors_required, credit_days, is_active, created_by, created_at, updated_at)
           VALUES (?, ?, ?, 'none', 0, ?, 'monthly', 'none', 0, 0, ?, 1, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          [id, d.name, d.saleType, d.installments, d.creditDays, actor.userId, now, now]);
        if (r2.changes > 0) {
          created += 1;
          await tx.run(
            `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at) VALUES (?, 'plan_templates', ?, 'insert', ?, ?, ?, ?)`,
            [ids.next(), id, JSON.stringify({ name: d.name, standard: true }), actor.userId, actor.deviceId, now]);
        }
      }
    });
    res.status(201).json({ data: { created } });
  }));

  // ── Plain reports (same queries as the desktop ReportRepository) ──
  r.get('/reports/customer-balances', guard.require('report.read'), asyncRoute(async (_req, res) => {
    res.json({ data: await driver.all(
      `SELECT c.id AS customer_id, c.full_name, COALESCE(b.balance, 0) AS balance FROM customers c
       LEFT JOIN v_customer_balance b ON b.customer_id = c.id WHERE c.deleted_at IS NULL ORDER BY c.full_name`) });
  }));
  r.get('/reports/sales', guard.require('report.read'), asyncRoute(async (req, res) => {
    const from = String(req.query['from'] ?? ''); const to = String(req.query['to'] ?? '');
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (!iso.test(from) || !iso.test(to)) throw new ValidationError('INVALID_DATE', 'from and to must be dates (YYYY-MM-DD)');
    res.json({ data: await driver.all(
      `SELECT s.id, s.sale_no, s.sale_type, s.sale_date, s.total_payable, c.full_name AS customer_name,
         COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS amount_paid,
         s.total_payable - COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS balance
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.branch_id = ? AND s.sale_date BETWEEN ? AND ? ORDER BY s.sale_date DESC, s.created_at DESC`,
      [req.actor!.branchId, from, to]) });
  }));
  r.get('/reports/stock-on-hand', guard.require('report.read'), asyncRoute(async (req, res) => {
    res.json({ data: await driver.all(
      `SELECT p.id AS product_id, p.model_code, p.name, COALESCE(s.qty_on_hand, 0) AS qty_on_hand FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ? WHERE p.is_active = 1 AND p.deleted_at IS NULL ORDER BY p.name`,
      [req.actor!.branchId]) });
  }));

  return r;
}
