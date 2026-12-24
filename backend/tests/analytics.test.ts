import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { SqliteDriver } from '../src/db/sqliteDriver.js';
import { AnalyticsRepository, type RangeFilter } from '../src/repositories/analytics.repository.js';
import { AnalyticsService } from '../src/services/analytics.service.js';
import { ExpenseRepository } from '../src/repositories/expense.repository.js';
import { FixedClock } from '../src/utils/dates.js';
import { parseRange } from '../src/utils/dateRange.js';
import type { Db } from '../src/db/connection.js';

const MIGRATION_DIR = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const NOW = '2026-12-24T10:00:00.000Z';

function seed(): Db {
  const db = new Database(':memory:') as Db;
  db.pragma('foreign_keys = ON');
  runMigrations(db, MIGRATION_DIR, () => NOW);
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...p);
  run(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('b1','B1','Main',1,?,?)`, NOW, NOW);
  run(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('d1','b1','PC1','PC','active',72,?,?)`, NOW, NOW);
  run(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r1','Owner','[]',1,?,?)`, NOW, NOW);
  run(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES ('u1','Owner','o','x','r1',1,1,?,?)`, NOW, NOW);
  run(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c1','Refrigerators',?,?), ('c2','ACs',?,?)`, NOW, NOW, NOW, NOW);
  run(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, reorder_level, created_at, updated_at)
       VALUES ('p1','c1','F1','Fridge',7000000,10000000,2,?,?), ('p2','c2','A1','AC',5000000,8000000,1,?,?)`, NOW, NOW, NOW, NOW);
  run(`INSERT INTO customers (id, customer_code, full_name, phone, created_by, device_id, created_at, updated_at) VALUES ('cu1','C1','Ali','0300','u1','d1',?,?)`, NOW, NOW);

  const sale = (id: string, no: string, type: string, date: string, at: string, total: number, disc: number, cust: string | null) =>
    run(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id, subtotal_cash_price, discount_amount, total_payable, created_by, device_id, created_at)
         VALUES (?,?, 'b1', ?, ?, ?, 'u1', ?, ?, ?, 'u1','d1', ?)`, id, no, cust, type, date, total + disc, disc, total, at);
  const item = (id: string, sale: string, prod: string, qty: number, price: number, cost: number) =>
    run(`INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_cash_price, unit_sale_price, unit_cost, line_total) VALUES (?,?,?,?,?,?,?,?)`,
      id, sale, prod, qty, price, price, cost, price * qty);

  // s1: cash, 2 fridges, 2026-12-20 15:30 UTC (= 20:30 PKT)
  sale('s1', 'S1', 'cash', '2026-12-20', '2026-12-20T15:30:00.000Z', 20000000, 0, null);
  item('i1', 's1', 'p1', 2, 10000000, 7000000);
  // s2: credit, 1 AC, 2026-12-21
  sale('s2', 'S2', 'credit', '2026-12-21', '2026-12-21T05:10:00.000Z', 8000000, 0, 'cu1');
  item('i2', 's2', 'p2', 1, 8000000, 5000000);
  // s3: reversed, must be excluded
  sale('s3', 'S3', 'cash', '2026-12-21', '2026-12-21T06:00:00.000Z', 9999999, 0, null);
  item('i3', 's3', 'p1', 1, 9999999, 7000000);
  run(`INSERT INTO reversals (id, ref_type, ref_id, reason, approved_by, created_by, device_id, created_at) VALUES ('rv1','sale','s3','test','u1','u1','d1',?)`, NOW);
  // s4: opening balance sale, must be excluded from trading figures
  sale('s4', 'S4', 'credit', '2026-12-21', '2026-12-21T07:00:00.000Z', 5000000, 0, 'cu1');
  run(`UPDATE sales SET is_opening_balance = 1 WHERE id = 's4'`);
  item('i4', 's4', 'p1', 1, 5000000, 0);
  // s5: installment sale (1 fridge) with plan: 3 installments due 2026-10-01, 2026-11-01, 2027-02-01 of 1,000,000 each
  sale('s5', 'S5', 'installment', '2026-09-01', '2026-09-01T05:00:00.000Z', 3000000, 0, 'cu1');
  item('i5', 's5', 'p1', 1, 3000000, 2000000);
  run(`INSERT INTO installment_plans (id, sale_id, status, start_date, financed_amount, installments_count, frequency, installment_amount, terms_snapshot, created_by, device_id, created_at)
       VALUES ('pl1','s5','active','2026-09-01',3000000,3,'monthly',1000000,'{}','u1','d1',?)`, NOW);
  run(`INSERT INTO installment_schedule (id, plan_id, seq_no, due_date, amount_due) VALUES ('sc1','pl1',1,'2026-10-01',1000000), ('sc2','pl1',2,'2026-11-01',1000000), ('sc3','pl1',3,'2027-02-01',1000000)`);

  const pay = (id: string, no: string, method: string, purpose: string, amount: number, at: string, planId: string | null, verified: boolean | null) => {
    run(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, plan_id, purpose, method, amount, transaction_ref, needs_verification, received_by, received_at, device_id, created_at)
         VALUES (?,?, 'b1','cu1', ?, ?, ?, ?, ?, ?, 'u1', ?, 'd1', ?)`,
      id, no, planId, purpose, method, amount, method === 'cash' ? null : `TID-${id}`, method === 'cash' ? 0 : 1, at, at);
    if (verified !== null) {
      run(`INSERT INTO payment_verifications (id, payment_id, decision, decided_by, device_id, decided_at) VALUES (?,?,?, 'u1','d1',?)`,
        `v-${id}`, id, verified ? 'verified' : 'rejected', at);
    }
  };
  pay('pa1', 'R1', 'cash', 'installment', 1000000, '2026-10-02T05:00:00.000Z', 'pl1', null); // covers installment 1
  pay('pa2', 'R2', 'bank', 'installment', 500000, '2026-12-22T05:00:00.000Z', 'pl1', true); // verified, partial on #2
  pay('pa3', 'R3', 'jazzcash', 'installment', 700000, '2026-12-22T06:00:00.000Z', 'pl1', null); // pending: must not count
  pay('pa4', 'R4', 'cash', 'credit', 300000, '2026-12-22T07:00:00.000Z', null, null);

  // stock: purchase 10 fridges 2026-12-01, sold 2 on 12-20, damage 1 on 12-22 ; 5 ACs bought, 1 sold
  const mv = (id: string, prod: string, qty: number, type: string, at: string) =>
    run(`INSERT INTO stock_movements (id, branch_id, product_id, qty_change, movement_type, created_by, device_id, created_at) VALUES (?, 'b1', ?, ?, ?, 'u1','d1', ?)`, id, prod, qty, type, at);
  mv('m1', 'p1', 10, 'purchase', '2026-12-01T05:00:00.000Z');
  mv('m2', 'p1', -2, 'sale', '2026-12-20T15:30:00.000Z');
  mv('m3', 'p1', -1, 'damage', '2026-12-22T05:00:00.000Z');
  mv('m4', 'p2', 5, 'purchase', '2026-12-01T05:00:00.000Z');
  mv('m5', 'p2', -1, 'sale', '2026-12-21T05:10:00.000Z');
  return db;
}

describe('AnalyticsRepository (SQLite)', () => {
  let repo: AnalyticsRepository;
  let db: Db;
  const base: RangeFilter = { branchId: 'b1', from: '2026-12-01', to: '2026-12-31' };

  before(() => { db = seed(); repo = new AnalyticsRepository(new SqliteDriver(db)); });

  it('totals exclude reversed and opening-balance sales; compute cost and units', async () => {
    const t = await repo.totals(base);
    assert.equal(t.sales_count, 2);
    assert.equal(t.revenue, 28000000);
    assert.equal(t.cost, 19000000); // 2*7,000,000 + 5,000,000
    assert.equal(t.units, 3);
  });

  it('product filter switches to line-level figures', async () => {
    const t = await repo.totals({ ...base, productId: 'p1' });
    assert.equal(t.sales_count, 1);
    assert.equal(t.revenue, 20000000);
    assert.equal(t.cost, 14000000);
    const c = await repo.totals({ ...base, categoryId: 'c2' });
    assert.equal(c.revenue, 8000000);
  });

  it('daily series is grouped by sale date', async () => {
    const d = await repo.daily(base);
    assert.deepEqual(d.map(r => [r.date, r.revenue]), [['2026-12-20', 20000000], ['2026-12-21', 8000000]]);
  });

  it('top products ranks by units and carries cost for margin', async () => {
    const top = await repo.topProducts(base, 10);
    assert.equal(top[0]!.name, 'Fridge');
    assert.equal(top[0]!.units, 2);
    assert.equal(top[0]!.cost, 14000000);
    assert.equal(top.length, 2);
  });

  it('category and sale-type breakdown', async () => {
    const cats = await repo.byCategory(base);
    assert.deepEqual(cats.map(c => c.category_name), ['Refrigerators', 'ACs']);
    const types = await repo.bySaleType(base);
    assert.deepEqual(types.map(t => t.sale_type).sort(), ['cash', 'credit']);
  });

  it('hourly buckets by UTC hour', async () => {
    const h = await repo.hourly(base);
    assert.deepEqual(h.map(x => x.hour_key), ['2026-12-20T15', '2026-12-21T05']);
  });

  it('collections count cash and verified online only, never pending', async () => {
    const c = await repo.collections('b1', '2026-12-01', '2026-12-31');
    const total = c.reduce((s, r) => s + r.amount, 0);
    assert.equal(total, 500000 + 300000); // pa2 verified + pa4 cash; pa3 pending excluded
    const pend = await repo.pendingSummary('b1');
    assert.equal(pend.pending_count, 1);
    assert.equal(pend.pending_amount, 700000);
  });

  it('installments due vs collected per shop day', async () => {
    const due = await repo.installmentsDue('b1', '2026-10-01', '2026-12-31');
    assert.deepEqual(due.map(d => [d.date, d.amount]), [['2026-10-01', 1000000], ['2026-11-01', 1000000]]);
    const got = await repo.installmentsCollected('b1', '2026-10-01', '2026-12-31');
    assert.deepEqual(got.map(d => [d.date, d.amount]), [['2026-10-02', 1000000], ['2026-12-22', 500000]]);
  });

  it('a payment after midnight Pakistan time belongs to the next shop day, not the UTC day', async () => {
    // 20:30 UTC on 12-22 is 01:30 PKT on 12-23
    db.prepare(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, plan_id, purpose, method, amount, needs_verification, received_by, received_at, device_id, created_at)
                VALUES ('pa9','R9','b1','cu1','pl1','installment','cash',250000,0,'u1','2026-12-22T20:30:00.000Z','d1','2026-12-22T20:30:00.000Z')`).run();
    const got = await repo.installmentsCollected('b1', '2026-12-22', '2026-12-23');
    assert.deepEqual(got.map(d => [d.date, d.amount]), [['2026-12-22', 500000], ['2026-12-23', 250000]]);
    const dec22 = await repo.cashPosition('b1', '2026-12-22');
    const dec23 = await repo.cashPosition('b1', '2026-12-23');
    assert.equal(dec22.cash_in, 300000); // pa4 only
    assert.equal(dec23.cash_in, 250000); // the 01:30 PKT payment
    db.prepare(`DELETE FROM payments WHERE id = 'pa9'`).run();
  });

  it('overdue plans apply payments oldest-due-first', async () => {
    const plans = await repo.overduePlans('b1', '2026-12-24');
    assert.equal(plans.length, 1);
    const p = plans[0]!;
    assert.equal(p.total_paid, 1500000); // 1,000,000 cash + 500,000 verified bank
    assert.equal(p.due_to_date, 2000000);
    assert.equal(p.overdue_amount, 500000);
    assert.equal(p.oldest_unpaid_due, '2026-11-01'); // installment 1 fully covered
    assert.equal(p.next_due_date, '2026-11-01');
  });

  it('credit customers show balance and last payment date', async () => {
    const c = await repo.creditCustomers();
    assert.equal(c.length, 1);
    assert.equal(c[0]!.last_payment_date, '2026-12-22');
  });

  it('stock statement balances: opening + movements = closing', async () => {
    const rows = await repo.stockStatement('b1', '2026-12-20', '2026-12-31', {});
    const fridge = rows.find(r => r.product_name === 'Fridge')!;
    assert.equal(fridge.opening, 10);
    assert.equal(fridge.sold, -2);
    assert.equal(fridge.damaged, -1);
    assert.equal(fridge.closing, 7);
    assert.equal(fridge.opening + fridge.purchased + fridge.sold + fridge.returned + fridge.transfer_in +
      fridge.transfer_out + fridge.damaged + fridge.adjusted, fridge.closing);
    const hist = await repo.stockMovements('b1', '2026-12-01', '2026-12-31', { type: 'sale', limit: 10, offset: 0 });
    assert.equal(hist.length, 2);
  });

  it('cash position separates cash in from cash that left the drawer', async () => {
    const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...p);
    run(`INSERT INTO expenses (id, branch_id, expense_date, category, amount, paid_from_cash, created_by, device_id, created_at) VALUES ('e1','b1','2026-12-22','Tea',150000,1,'u1','d1',?), ('e2','b1','2026-12-22','Rent',900000,0,'u1','d1',?)`, NOW, NOW);
    const cp = await repo.cashPosition('b1', '2026-12-22');
    assert.equal(cp.cash_in, 300000); // pa4 cash; pa2 bank and pa3 pending are not cash
    assert.equal(cp.expenses_cash, 150000); // bank-paid rent excluded
    assert.equal(cp.cash_out, 150000); // summed in SQL: expenses + supplier + refunds
    assert.equal(cp.supplier_cash, 0);
    assert.equal(cp.refunds_cash, 0);
  });

  it('upcoming dues list only installments not yet covered, showing the unpaid part', async () => {
    // plan pl1: 1,000,000 each due 2026-10-01, 2026-11-01, 2027-02-01; 1,500,000 paid so far
    const dues = await repo.upcomingDues('b1', '2026-12-31', 30);
    assert.deepEqual(dues.map(d => [d.due_date, d.amount_due]), [['2026-11-01', 500000]]); // #1 paid, #2 half paid, #3 not due yet
    const later = await repo.upcomingDues('b1', '2027-03-01', 30);
    assert.deepEqual(later.map(d => [d.due_date, d.amount_due]), [['2026-11-01', 500000], ['2027-02-01', 1000000]]);
  });

  it('low stock uses each product reorder level', async () => {
    // fridge stock 7 / reorder 2, AC stock 4 / reorder 1: nothing low yet
    assert.equal((await repo.lowStockItems('b1', 10)).length, 0);
    db.prepare(`UPDATE products SET reorder_level = 7 WHERE id = 'p1'`).run();
    const low = await repo.lowStockItems('b1', 10);
    assert.deepEqual(low.map(l => [l.model_code, l.qty_on_hand]), [['F1', 7]]);
    db.prepare(`UPDATE products SET reorder_level = 2 WHERE id = 'p1'`).run();
    // a catalog product that was never bought has no stock rows and is not a "low stock" alert
    db.prepare(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, reorder_level, created_at, updated_at) VALUES ('p9','c1','NEVER','Never stocked',1,2,0,?,?)`).run(NOW, NOW);
    assert.equal((await repo.lowStockItems('b1', 10)).length, 0);
    db.prepare(`DELETE FROM products WHERE id = 'p9'`).run();
  });

  it('service overview composes everything', async () => {
    const svc = new AnalyticsService(repo, new ExpenseRepository(new SqliteDriver(db)), new FixedClock(NOW));
    const o = await svc.overview(base);
    assert.equal(o.totals.revenue, 28000000);
    assert.equal(o.collections.reduce((n, c) => n + c.amount, 0), 800000);
    const snap = await svc.snapshot('b1', '2026-12-24');
    assert.equal(snap.pending.pending_count, 1);
    assert.ok(snap.receivables.outstanding > 0);
    assert.equal(snap.overdue.plans_behind, 1);
    assert.equal(snap.overdue.overdue_amount, 500000); // same figure the per-plan report gives
  });

  it('service defaults to the shop calendar date, not the UTC date', () => {
    // 21:00 UTC on 12-24 is already 02:00 PKT on 12-25
    const svc = new AnalyticsService(repo, new ExpenseRepository(new SqliteDriver(db)), new FixedClock('2026-12-24T21:00:00.000Z'));
    assert.equal(svc.today(), '2026-12-25');
  });

  it('a reversed sale plan is not counted as money due', async () => {
    db.prepare(`INSERT INTO reversals (id, ref_type, ref_id, reason, approved_by, created_by, device_id, created_at) VALUES ('rv5','sale','s5','t','u1','u1','d1',?)`).run(NOW);
    assert.equal((await repo.overduePlans('b1', '2026-12-24')).length, 0);
    assert.equal((await repo.upcomingDues('b1', '2027-03-01', 30)).length, 0);
    assert.equal((await repo.installmentsDue('b1', '2026-10-01', '2026-12-31')).length, 0);
    assert.equal((await repo.overdueSummary('b1', '2026-12-24')).plans_behind, 0);
    db.prepare(`DELETE FROM reversals WHERE id = 'rv5'`).run();
  });
});

describe('parseRange', () => {
  it('defaults to today and validates', () => {
    assert.deepEqual(parseRange(undefined, undefined, '2026-12-24'), { from: '2026-12-24', to: '2026-12-24' });
    assert.throws(() => parseRange('2026-02-30', '2026-03-01', 'x'));
    assert.throws(() => parseRange('2026-12-10', '2026-12-01', 'x'));
    assert.throws(() => parseRange('2000-01-01', '2026-12-01', 'x'));
  });
});

import { ExpenseService } from '../src/services/expense.service.js';
import { AsyncUnitOfWork } from '../src/db/asyncTransaction.js';
import { AsyncAuditRepository } from '../src/repositories/asyncAudit.repository.js';
import { AsyncAuditWriter } from '../src/services/asyncAudit.writer.js';
import { UuidV7Generator } from '../src/utils/id.js';

describe('ExpenseService', () => {
  it('creates, reports by category, voids once, and audits both', async () => {
    const db = seed();
    const driver = new SqliteDriver(db);
    const clock = new FixedClock(NOW);
    const ids = new UuidV7Generator();
    const repo = new ExpenseRepository(driver);
    const svc = new ExpenseService(repo, new AsyncAuditWriter(new AsyncAuditRepository(driver), ids, clock), new AsyncUnitOfWork(driver), ids, clock);
    const actor = { userId: 'u1', deviceId: 'd1', branchId: 'b1', roleId: 'r1', permissions: [], isOwner: true };

    const a = await svc.create({ expenseDate: '2026-12-22', category: 'Rent', amount: 5000000, paidFromCash: false }, actor);
    await svc.create({ expenseDate: '2026-12-23', category: 'Tea', description: 'staff', amount: 150000, paidFromCash: true }, actor);

    let rep = await svc.report('b1', '2026-12-01', '2026-12-31');
    assert.equal(rep.total.amount, 5150000);
    assert.equal(rep.by_category[0]!.category, 'Rent');
    assert.equal(rep.rows.length, 2);

    await svc.void(a.id, 'entered twice', actor);
    rep = await svc.report('b1', '2026-12-01', '2026-12-31');
    assert.equal(rep.total.amount, 150000);
    assert.equal(rep.rows.length, 2); // voided row stays visible for audit
    assert.ok(rep.rows.find(r => r.id === a.id)!.voided_at);
    await assert.rejects(() => svc.void(a.id, 'again', actor), /already been voided/);
    const updates = db.prepare(`SELECT COUNT(*) AS c FROM audit_log WHERE table_name = 'expenses' AND action = 'update'`).get() as { c: number };
    assert.equal(updates.c, 1, 'a refused second void writes no audit row');

    const audits = db.prepare(`SELECT action FROM audit_log WHERE table_name = 'expenses'`).all() as Array<{ action: string }>;
    assert.equal(audits.length, 3);
    assert.equal((await svc.total('b1', '2026-12-01', '2026-12-31')).entries, 1);
  });
});
