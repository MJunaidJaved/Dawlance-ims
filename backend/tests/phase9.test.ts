import { describe, it, before, after } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { FixedClock } from '../src/utils/dates.js';
import { Pbkdf2Hasher } from '../src/utils/password.js';
import { ALL_PERMISSIONS } from '../src/auth/permissions.js';
import type { Db } from '../src/db/connection.js';

const MIG = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

describe('Phase 9 — change is returned on the spot and cash sales are recorded', () => {
  let server: http.Server;
  let base = '';
  let db: Db;
  let H: Record<string, string> = {};

  const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  const sale = (extra: Record<string, unknown>) => post('/api/sales', {
    saleType: 'cash', saleDate: '2026-12-24',
    items: [{ productId: 'prod1', quantity: 1, unitCashPrice: 1000000, unitSalePrice: 1000000, unitCost: 700000 }],
    ...extra,
  });

  before(async () => {
    db = new Database(':memory:') as Db;
    db.pragma('foreign_keys = ON');
    const now = '2026-12-24T10:00:00.000Z';
    runMigrations(db, MIG, () => now);
    const clock = new FixedClock(now);
    db.prepare(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('b1','B1','Main',1,?,?)`).run(now, now);
    db.prepare(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('d1','b1','PC1','PC','active',72,?,?)`).run(now, now);
    db.prepare(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r1','Owner',?,1,?,?)`).run(JSON.stringify(ALL_PERMISSIONS), now, now);
    db.prepare(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES ('u1','Owner','owner',?,'r1',1,1,?,?)`).run(new Pbkdf2Hasher().hash('pass123'), now, now);
    db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('cat1','Fridges',?,?)`).run(now, now);
    db.prepare(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at) VALUES ('prod1','cat1','F1','Fridge',700000,1000000,0,1,?,?)`).run(now, now);
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, created_by, device_id, created_at, updated_at) VALUES ('cu1','C1','Ali','0300','u1','d1',?,?)`).run(now, now);
    db.prepare(`INSERT INTO stock_movements (id, branch_id, product_id, qty_change, movement_type, created_by, device_id, created_at) VALUES ('m1','b1','prod1',50,'purchase','u1','d1',?)`).run(now);
    const { app, ctx } = createApp({ db, clock });
    H = { 'Content-Type': 'application/json', Authorization: `Bearer ${(await ctx.authService.login('owner', 'pass123', 'd1')).token}` };
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  after(async () => { await new Promise<void>(r => server.close(() => r())); });

  it('a cash sale records its payment and returns the change to give', async () => {
    const res = await sale({ paymentMethod: 'cash', amountTendered: 1200000 });
    assert.equal(res.status, 201);
    const { data } = await res.json() as { data: { id: string; changeDue: number; tendered: number; receiptNo: string } };
    assert.equal(data.changeDue, 200000);
    assert.equal(data.tendered, 1200000);
    const p = db.prepare(`SELECT amount, tendered_amount, change_amount, purpose, method FROM payments WHERE sale_id = ?`).get(data.id) as Record<string, unknown>;
    assert.deepEqual(p, { amount: 1000000, tendered_amount: 1200000, change_amount: 200000, purpose: 'cash_sale', method: 'cash' });
  });

  it('exact cash and a sale with no payment details both record the full total and no change', async () => {
    const exact = await (await sale({ paymentMethod: 'cash', amountTendered: 1000000 })).json() as { data: { changeDue: number; id: string } };
    assert.equal(exact.data.changeDue, 0);
    const bare = await (await sale({})).json() as { data: { changeDue: number; id: string } };
    assert.equal(bare.data.changeDue, 0);
    const row = db.prepare(`SELECT amount, change_amount FROM payments WHERE sale_id = ?`).get(bare.data.id) as { amount: number; change_amount: number };
    assert.deepEqual(row, { amount: 1000000, change_amount: 0 });
  });

  it('refuses a cash sale that is not paid in full, and records nothing', async () => {
    const before = (db.prepare('SELECT COUNT(*) AS c FROM sales').get() as { c: number }).c;
    const res = await sale({ paymentMethod: 'cash', amountTendered: 900000 });
    assert.equal(res.status, 400);
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM sales').get() as { c: number }).c, before, 'the whole sale rolled back');
  });

  it('online payments must be exact and need a reference; they wait for verification', async () => {
    assert.equal((await sale({ paymentMethod: 'jazzcash', amountTendered: 1100000, transactionRef: 'T1' })).status, 400);
    assert.equal((await sale({ paymentMethod: 'jazzcash', amountTendered: 1000000 })).status, 400);
    const ok = await (await sale({ paymentMethod: 'jazzcash', amountTendered: 1000000, transactionRef: 'T-OK-1' })).json() as { data: { id: string } };
    const p = db.prepare(`SELECT needs_verification AS n FROM payments WHERE sale_id = ?`).get(ok.data.id) as { n: number };
    assert.equal(p.n, 1);
  });

  it('the drawer only gains what was applied: change never counts as cash in', async () => {
    const cash = db.prepare(`SELECT COALESCE(SUM(amount),0) AS s, COALESCE(SUM(change_amount),0) AS c FROM v_effective_payments WHERE method = 'cash' AND purpose = 'cash_sale'`).get() as { s: number; c: number };
    assert.equal(cash.s, 3000000); // three paid cash sales of 1,000,000 each
    assert.equal(cash.c, 200000);
  });

  it('collecting a cash payment on a credit balance caps at what is owed and returns the rest as change', async () => {
    const cr = await (await sale({ saleType: 'credit', customerId: 'cu1' })).json() as { data: { id: string } };
    const res = await post('/api/payments', { customerId: 'cu1', saleId: cr.data.id, purpose: 'credit', method: 'cash', amount: 1500000 });
    assert.equal(res.status, 201);
    const { data } = await res.json() as { data: { applied: number; tendered: number; changeDue: number; id: string } };
    assert.deepEqual([data.applied, data.tendered, data.changeDue], [1000000, 1500000, 500000]);
    // replaying the same request (same id) returns the same answer and records nothing new
    const again = await post('/api/payments', { id: data.id, customerId: 'cu1', saleId: cr.data.id, purpose: 'credit', method: 'cash', amount: 1500000 });
    const twice = await again.json() as { data: { changeDue: number; applied: number } };
    assert.deepEqual([twice.data.applied, twice.data.changeDue], [1000000, 500000]);
    assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM payments WHERE sale_id = ?`).get(cr.data.id) as { c: number }).c, 1);
    // balance is now zero, so another payment is refused rather than turned into a credit
    const more = await post('/api/payments', { customerId: 'cu1', saleId: cr.data.id, purpose: 'credit', method: 'cash', amount: 100 });
    assert.equal(more.status, 400);
  });

  it('standard plans: created on request, once; no invented rates; the sale screen can list them', async () => {
    assert.equal(((await (await fetch(`${base}/api/installments/templates`, { headers: H })).json()) as { data: unknown[] }).data.length, 0);
    const a = await post('/api/plan-templates/defaults', {});
    assert.equal(a.status, 201);
    assert.equal(((await a.json()) as { data: { created: number } }).data.created, 4);
    assert.equal(((await (await post('/api/plan-templates/defaults', {})).json()) as { data: { created: number } }).data.created, 0);
    const list = ((await (await fetch(`${base}/api/installments/templates`, { headers: H })).json()) as { data: Array<{ sale_type: string; installments_count: number | null; markup_value: number; advance_value: number; credit_days: number | null }> }).data;
    assert.deepEqual(list.map(p => [p.sale_type, p.installments_count]), [['credit', null], ['installment', 3], ['installment', 6], ['installment', 12]]);
    assert.ok(list.every(p => p.markup_value === 0 && p.advance_value === 0));
    assert.equal(list[0]!.credit_days, 30);
  });

  it('a non-cash overpayment is refused', async () => {
    const cr = await (await sale({ saleType: 'credit', customerId: 'cu1' })).json() as { data: { id: string } };
    const res = await post('/api/payments', { customerId: 'cu1', saleId: cr.data.id, purpose: 'credit', method: 'bank', transactionRef: 'B-1', amount: 1500000 });
    assert.equal(res.status, 400);
  });

  it('a payment against a customer balance with no sale uses the customer total as the cap', async () => {
    const cr = await (await sale({ saleType: 'credit', customerId: 'cu1' })).json() as { data: { id: string } };
    void cr;
    // the customer now owes two unpaid credit sales (the refused-bank test left one): 2,000,000 in total
    const res = await post('/api/payments', { customerId: 'cu1', purpose: 'credit', method: 'cash', amount: 5000000 });
    const { data } = await res.json() as { data: { applied: number; changeDue: number } };
    assert.equal(data.applied, 2000000);
    assert.equal(data.changeDue, 3000000);
  });
});

describe('Phase 9b — a product price can never be zero', () => {
  it('the database itself refuses a zero or negative price, on insert and on update', () => {
    const db = new Database(':memory:') as Db;
    runMigrations(db, MIG, () => '2026-12-24T10:00:00.000Z');
    db.exec(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c','C','x','x')`);
    const ins = (cost: number, cash: number) => () => db.prepare(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, created_at, updated_at) VALUES (lower(hex(randomblob(8))),'c',lower(hex(randomblob(4))),'P',?,?,'x','x')`).run(cost, cash);
    assert.throws(ins(0, 100), /more than zero/);
    assert.throws(ins(100, 0), /more than zero/);
    assert.throws(ins(-1, 100), /more than zero/);
    assert.doesNotThrow(ins(100, 100));
    db.exec(`UPDATE products SET reorder_level = 3`); // unrelated edits are never blocked
    assert.throws(() => db.exec(`UPDATE products SET cash_price = 0`), /more than zero/);
    assert.throws(() => db.exec(`UPDATE products SET cost_price = 0`), /more than zero/);
  });

  it('rows that already exist are never rewritten by the rule (only new writes are checked)', () => {
    const db = new Database(':memory:') as Db;
    const fs = require('node:fs') as typeof import('node:fs');
    for (const f of ['001_init.sql', '002_product_image.sql', '003_product_details.sql', '004_catalog.sql', '005_product_indexes.sql', '006_expenses.sql', '007_report_indexes.sql', '008_payment_change.sql', '009_sync_two_way.sql']) db.exec(fs.readFileSync(`${MIG}/${f}`, 'utf8'));
    db.exec(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c','C','x','x');
             INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_active, created_at, updated_at) VALUES ('a','c','A','A',0,0,0,'x','x')`);
    db.exec(fs.readFileSync(`${MIG}/010_product_prices_positive.sql`, 'utf8'));
    assert.deepEqual(db.prepare(`SELECT cash_price, cost_price FROM products WHERE id = 'a'`).get(), { cash_price: 0, cost_price: 0 });
    db.exec(`UPDATE products SET reorder_level = 2 WHERE id = 'a'`); // editing other fields of an old row still works
    assert.throws(() => db.exec(`UPDATE products SET cash_price = 0 WHERE id = 'a'`), /more than zero/);
  });
});
