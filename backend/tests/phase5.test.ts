import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import http from 'node:http';
import { runMigrations } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { FixedClock } from '../src/utils/dates.js';
import { Pbkdf2Hasher } from '../src/utils/password.js';
import type { Db } from '../src/db/connection.js';

const MIGRATION_DIR = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

function freshDb(): Db {
  const db = new Database(':memory:') as Db;
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db, MIGRATION_DIR, () => new Date().toISOString());
  return db;
}

// All amounts in paisa (Rs 1 = 100 paisa).
// Rs 115,000 = 11_500_000 paisa
// Rs  23,000 =  2_300_000 paisa
// Rs  92,000 =  9_200_000 paisa
// Rs  15,334 =  1_533_400 paisa
// Rs  76,666 =  7_666_600 paisa
// Rs  99,666 =  9_966_600 paisa

const ALL_PERMS = [
  'user.manage', 'role.manage', 'branch.manage', 'device.manage', 'device.revoke',
  'setting.read', 'setting.write', 'category.manage', 'product.manage',
  'supplier.manage', 'purchase.create', 'purchase.read', 'inventory.read',
  'inventory.adjust', 'transfer.create', 'transfer.receive', 'customer.create',
  'customer.read', 'customer.update', 'guarantor.manage', 'plan_template.manage',
  'sale.create', 'sale.read', 'sale_return.create', 'installment.read',
  'installment.restructure', 'payment.create', 'payment.read', 'payment.verify',
  'adjustment.create', 'reversal.create', 'repossession.create', 'closing.create',
  'closing.reopen', 'import.run', 'report.read',
];

interface SeedResult {
  db: Db;
  server: http.Server;
  baseUrl: string;
  token: string;
  customerId: string;
  productId: string;
  planTemplateId: string;
}

async function seedPhase5(): Promise<SeedResult> {
  const db = freshDb();
  const clock = new FixedClock('2026-08-01T10:00:00.000Z');
  const hasher = new Pbkdf2Hasher();

  db.prepare(
    `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
  ).run('b1', 'B1', 'Main Branch', clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
  ).run('d1', 'b1', 'PC1', 'Test PC', clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
  ).run('role-owner', 'Owner', JSON.stringify(ALL_PERMS), clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
  ).run('u-owner', 'The Owner', 'owner', hasher.hash('pass123'), 'role-owner', clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
  ).run('cat1', 'Refrigerators', clock.nowIso(), clock.nowIso());

  // Product: cash_price Rs 100,000 (10_000_000 paisa)
  db.prepare(
    `INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run('prod1', 'cat1', '9178LF', 'Dawlance 9178 LF', 7500000, 10000000, 1, clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO suppliers (id, name, phone, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run('sup1', 'Dawlance Corp', '03001234567', clock.nowIso(), clock.nowIso());

  // Purchase 1 serialized unit so we have stock to sell
  const { app, ctx } = createApp({ db, clock });
  const login = await ctx.authService.login('owner', 'pass123', 'd1');
  const token = login.token;

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // Purchase a unit
  await fetch(`${baseUrl}/api/purchases`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      supplierId: 'sup1',
      purchaseDate: '2026-08-01',
      items: [{ productId: 'prod1', quantity: 1, unitCost: 7500000, serialNos: ['SN-SALE-001'] }],
    }),
  });

  // Create customer
  const custRes = await fetch(`${baseUrl}/api/customers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: 'cust1',
      fullName: 'Ali Khan',
      phone: '03001112222',
    }),
  });
  assert.equal(custRes.status, 201);

  // Create plan template: fixed_markup_amount Rs 15,000 = 1_500_000 paisa
  // Cash price Rs 100,000 + markup Rs 15,000 = Rs 115,000 total payable
  // 20% advance on total_payable = Rs 23,000
  // 12 monthly installments
  const tmplRes = await fetch(`${baseUrl}/api/plan-templates`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: 'tmpl1',
      name: '12 Months Standard',
      saleType: 'installment',
      pricingMethod: 'fixed_markup_amount',
      markupValue: 1500000,
      installmentsCount: 12,
      frequency: 'monthly',
      advanceType: 'percent',
      advanceValue: 2000,
      advanceIsMinimum: 1,
      guarantorsRequired: 0,
    }),
  });
  assert.equal(tmplRes.status, 201);

  return {
    db,
    server,
    baseUrl,
    token,
    customerId: 'cust1',
    productId: 'prod1',
    planTemplateId: 'tmpl1',
  };
}

describe('Phase 5 — Money slice: exact acceptance figures', () => {
  let seed: SeedResult;
  let saleId: string;
  let planId: string;
  let advancePaymentId: string;

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${seed.token}`,
  });

  before(async () => {
    seed = await seedPhase5();
  });

  after(async () => {
    if (seed?.server) await new Promise<void>((resolve) => { seed.server.close(() => { resolve(); }); });
  });

  // ---- Step 1: Installment sale, total payable Rs 115,000, advance Rs 23,000 ----

  it('create installment sale — total payable 11_500_000, advance 2_300_000', async () => {
    const unitRow = seed.db.prepare(
      "SELECT id FROM stock_units WHERE product_id = 'prod1' AND status = 'in_stock' LIMIT 1",
    ).get() as { id: string };

    const res = await fetch(`${seed.baseUrl}/api/sales`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'sale1',
        customerId: seed.customerId,
        saleType: 'installment',
        saleDate: '2026-08-01',
        planTemplateId: seed.planTemplateId,
        advanceAmount: 2300000,
        items: [{
          productId: seed.productId,
          stockUnitId: unitRow.id,
          quantity: 1,
          unitCashPrice: 10000000,
          unitSalePrice: 11500000,
          unitCost: 7500000,
        }],
        guarantorIds: [],
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string; saleNo: string; planId: string } };
    saleId = body.data.id;
    planId = body.data.planId;
    assert.ok(saleId);
    assert.ok(planId);

    // Verify sale row
    const sale = seed.db.prepare('SELECT total_payable FROM sales WHERE id = ?').get(saleId) as { total_payable: number };
    assert.equal(sale.total_payable, 11500000);

    // Verify plan row
    const plan = seed.db.prepare('SELECT financed_amount, advance_amount FROM installment_plans WHERE id = ?').get(planId) as { financed_amount: number; advance_amount: number };
    assert.equal(plan.advance_amount, 2300000);
    assert.equal(plan.financed_amount, 9200000); // 11_500_000 - 2_300_000

    // Advance payment was recorded
    const advPmt = seed.db.prepare(
      "SELECT id, amount FROM payments WHERE sale_id = ? AND purpose = 'advance'",
    ).get(saleId) as { id: string; amount: number };
    assert.equal(advPmt.amount, 2300000);
    advancePaymentId = advPmt.id;
  });

  it('customer balance is 9_200_000 (92,000 paisa) after sale', () => {
    const row = seed.db.prepare(
      'SELECT balance FROM v_customer_balance WHERE customer_id = ?',
    ).get(seed.customerId) as { balance: number };
    assert.equal(row.balance, 9200000);
  });

  // ---- Step 2: Pending JazzCash payment of Rs 15,334 ----

  it('record pending JazzCash payment of 1_533_400 — balance still 9_200_000', async () => {
    const res = await fetch(`${seed.baseUrl}/api/payments`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'pmt-jz1',
        customerId: seed.customerId,
        saleId,
        planId,
        purpose: 'installment',
        method: 'jazzcash',
        amount: 1533400,
        transactionRef: 'JZ-TXN-001',
        payerName: 'Ali Khan',
        payerNumber: '03001112222',
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string; receiptNo: string } };
    assert.ok(body.data.receiptNo);

    // Balance unchanged — pending payment does not reduce it
    const bal = seed.db.prepare(
      'SELECT balance FROM v_customer_balance WHERE customer_id = ?',
    ).get(seed.customerId) as { balance: number };
    assert.equal(bal.balance, 9200000);

    // Count pending
    const pending = seed.db.prepare(
      'SELECT COUNT(*) AS cnt FROM v_pending_payments WHERE customer_id = ?',
    ).get(seed.customerId) as { cnt: number };
    assert.equal(pending.cnt, 1);
  });

  // ---- Step 3: Verify that payment -> balance drops ----

  it('verify the JazzCash payment — balance drops to 7_666_600', async () => {
    const res = await fetch(`${seed.baseUrl}/api/payments/pmt-jz1/verify`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        decision: 'verified',
      }),
    });
    assert.equal(res.status, 200);

    const bal = seed.db.prepare(
      'SELECT balance FROM v_customer_balance WHERE customer_id = ?',
    ).get(seed.customerId) as { balance: number };
    assert.equal(bal.balance, 7666600);
  });

  // ---- Step 4: Duplicate transaction ref -> 409 ----

  it('reuse same transaction ref on new payment -> 409 DUPLICATE_TRANSACTION_REF', async () => {
    const res = await fetch(`${seed.baseUrl}/api/payments`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'pmt-jz2',
        customerId: seed.customerId,
        saleId,
        planId,
        purpose: 'installment',
        method: 'jazzcash',
        amount: 500000,
        transactionRef: 'JZ-TXN-001',
        payerName: 'Ali Khan',
        payerNumber: '03001112222',
      }),
    });
    assert.equal(res.status, 409);
    const body = await res.json() as { error: { code: string } };
    assert.equal(body.error.code, 'DUPLICATE_TRANSACTION_REF');
  });

  // ---- Step 5: Reverse the advance -> balance increases ----

  it('reverse advance payment — balance becomes 9_966_600', async () => {
    const res = await fetch(`${seed.baseUrl}/api/reversals`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        refType: 'payment',
        refId: advancePaymentId,
        reason: 'Customer changed payment method',
      }),
    });
    assert.equal(res.status, 201);

    const bal = seed.db.prepare(
      'SELECT balance FROM v_customer_balance WHERE customer_id = ?',
    ).get(seed.customerId) as { balance: number };
    assert.equal(bal.balance, 9966600);
  });
});

describe('Phase 5 — Idempotent payment insert', () => {
  let seed: SeedResult;
  let saleId: string;
  let planId: string;

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${seed.token}`,
  });

  before(async () => {
    seed = await seedPhase5();

    const unitRow = seed.db.prepare(
      "SELECT id FROM stock_units WHERE product_id = 'prod1' AND status = 'in_stock' LIMIT 1",
    ).get() as { id: string };

    const saleRes = await fetch(`${seed.baseUrl}/api/sales`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'sale-idem',
        customerId: seed.customerId,
        saleType: 'installment',
        saleDate: '2026-08-01',
        planTemplateId: seed.planTemplateId,
        advanceAmount: 2300000,
        items: [{
          productId: seed.productId,
          stockUnitId: unitRow.id,
          quantity: 1,
          unitCashPrice: 10000000,
          unitSalePrice: 11500000,
          unitCost: 7500000,
        }],
        guarantorIds: [],
      }),
    });
    const saleBody = await saleRes.json() as { data: { id: string; planId: string } };
    saleId = saleBody.data.id;
    planId = saleBody.data.planId;
  });

  after(async () => {
    if (seed?.server) await new Promise<void>((resolve) => { seed.server.close(() => { resolve(); }); });
  });

  it('same payment id POSTed twice -> one row, one document number', async () => {
    const body = JSON.stringify({
      id: 'pmt-idem',
      customerId: seed.customerId,
      saleId,
      planId,
      purpose: 'installment',
      method: 'cash',
      amount: 500000,
    });

    const res1 = await fetch(`${seed.baseUrl}/api/payments`, {
      method: 'POST',
      headers: headers(),
      body,
    });
    assert.equal(res1.status, 201);
    const data1 = (await res1.json() as { data: { receiptNo: string } }).data;

    const res2 = await fetch(`${seed.baseUrl}/api/payments`, {
      method: 'POST',
      headers: headers(),
      body,
    });
    assert.equal(res2.status, 201);
    const data2 = (await res2.json() as { data: { receiptNo: string } }).data;

    assert.equal(data1.receiptNo, data2.receiptNo);

    const rows = seed.db.prepare('SELECT COUNT(*) AS cnt FROM payments WHERE id = ?').get('pmt-idem') as { cnt: number };
    assert.equal(rows.cnt, 1);
  });
});

describe('Phase 5 — Plan uses terms_snapshot, ignores later template edits', () => {
  let seed: SeedResult;

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${seed.token}`,
  });

  before(async () => {
    seed = await seedPhase5();
  });

  after(async () => {
    if (seed?.server) await new Promise<void>((resolve) => { seed.server.close(() => { resolve(); }); });
  });

  it('changing template after sale does not change plan snapshot', async () => {
    const unitRow = seed.db.prepare(
      "SELECT id FROM stock_units WHERE product_id = 'prod1' AND status = 'in_stock' LIMIT 1",
    ).get() as { id: string };

    const saleRes = await fetch(`${seed.baseUrl}/api/sales`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'sale-snap',
        customerId: seed.customerId,
        saleType: 'installment',
        saleDate: '2026-08-01',
        planTemplateId: seed.planTemplateId,
        advanceAmount: 2300000,
        items: [{
          productId: seed.productId,
          stockUnitId: unitRow.id,
          quantity: 1,
          unitCashPrice: 10000000,
          unitSalePrice: 11500000,
          unitCost: 7500000,
        }],
        guarantorIds: [],
      }),
    });
    assert.equal(saleRes.status, 201);
    const { planId } = (await saleRes.json() as { data: { planId: string } }).data;

    // Grab snapshot before template edit
    const planBefore = seed.db.prepare('SELECT terms_snapshot FROM installment_plans WHERE id = ?').get(planId) as { terms_snapshot: string };
    const snapshotBefore = JSON.parse(planBefore.terms_snapshot);

    // Edit the template: change markup to 2_000_000 paisa
    await fetch(`${seed.baseUrl}/api/plan-templates/${seed.planTemplateId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({
        markupValue: 2000000,
      }),
    });

    // Snapshot unchanged
    const planAfter = seed.db.prepare('SELECT terms_snapshot FROM installment_plans WHERE id = ?').get(planId) as { terms_snapshot: string };
    const snapshotAfter = JSON.parse(planAfter.terms_snapshot);
    assert.deepEqual(snapshotBefore, snapshotAfter);
  });
});

describe('Phase 5 — Guarantor count 0 is accepted', () => {
  let seed: SeedResult;

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${seed.token}`,
  });

  before(async () => {
    seed = await seedPhase5();
  });

  after(async () => {
    if (seed?.server) await new Promise<void>((resolve) => { seed.server.close(() => { resolve(); }); });
  });

  it('sale with 0 guarantors succeeds when template requires 0', async () => {
    const unitRow = seed.db.prepare(
      "SELECT id FROM stock_units WHERE product_id = 'prod1' AND status = 'in_stock' LIMIT 1",
    ).get() as { id: string };

    const res = await fetch(`${seed.baseUrl}/api/sales`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: 'sale-g0',
        customerId: seed.customerId,
        saleType: 'installment',
        saleDate: '2026-08-01',
        planTemplateId: seed.planTemplateId,
        advanceAmount: 2300000,
        items: [{
          productId: seed.productId,
          stockUnitId: unitRow.id,
          quantity: 1,
          unitCashPrice: 10000000,
          unitSalePrice: 11500000,
          unitCost: 7500000,
        }],
        guarantorIds: [],
      }),
    });
    assert.equal(res.status, 201);
  });
});

describe('Phase 5 — Rollback: forced failure after payment insert leaves nothing', () => {
  let db: Db;

  before(() => {
    db = freshDb();
    const clock = new FixedClock('2026-08-01T10:00:00.000Z');
    const hasher = new Pbkdf2Hasher();

    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b1', 'B1', 'Main', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
    ).run('d1', 'b1', 'PC1', 'Test PC', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('role-owner', 'Owner', JSON.stringify(ALL_PERMS), clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    ).run('u-owner', 'The Owner', 'owner', hasher.hash('pass123'), 'role-owner', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO customers (id, customer_code, full_name, phone, status, home_branch_id, created_by, device_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    ).run('cust-rb', 'B1-PC1-C000001', 'Rollback Ali', '03009998888', 'b1', 'u-owner', 'd1', clock.nowIso(), clock.nowIso());

    // Insert a sale row directly (we just need a sale_id for the payment FK)
    db.prepare(
      `INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id,
       subtotal_cash_price, total_payable, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, 'installment', '2026-08-01', ?, ?, ?, ?, ?, ?)`,
    ).run('sale-rb', 'B1-PC1-S000001', 'b1', 'cust-rb', 'u-owner', 10000000, 11500000, 'u-owner', 'd1', clock.nowIso());
  });

  it('transaction rolls back: no payment, no audit, no outbox on failure', () => {
    const paymentsBefore = (db.prepare('SELECT COUNT(*) AS cnt FROM payments').get() as { cnt: number }).cnt;
    const auditBefore = (db.prepare("SELECT COUNT(*) AS cnt FROM audit_log WHERE table_name = 'payments'").get() as { cnt: number }).cnt;

    // Simulate a transaction that inserts a payment then throws
    assert.throws(() => {
      db.transaction(() => {
        db.prepare(
          `INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, purpose, method, amount,
           needs_verification, received_by, received_at, device_id, created_at)
           VALUES (?, ?, ?, ?, ?, 'installment', 'cash', ?, 0, ?, ?, ?, ?)`,
        ).run('pmt-rb', 'B1-PC1-R999999', 'b1', 'cust-rb', 'sale-rb', 500000, 'u-owner', clock.nowIso(), 'd1', clock.nowIso());

        db.prepare(
          `INSERT INTO audit_log (id, table_name, record_id, action, user_id, device_id, created_at)
           VALUES (?, 'payments', ?, 'insert', ?, ?, ?)`,
        ).run('audit-rb', 'pmt-rb', 'u-owner', 'd1', clock.nowIso());

        db.prepare(
          `INSERT INTO sync_outbox (table_name, record_id, operation, payload, created_at)
           VALUES ('payments', ?, 'insert', '{}', ?)`,
        ).run('pmt-rb', clock.nowIso());

        throw new Error('Simulated crash after payment insert');
      })();
    }, /Simulated crash/);

    const paymentsAfter = (db.prepare('SELECT COUNT(*) AS cnt FROM payments').get() as { cnt: number }).cnt;
    const auditAfter = (db.prepare("SELECT COUNT(*) AS cnt FROM audit_log WHERE table_name = 'payments'").get() as { cnt: number }).cnt;
    const outboxAfter = (db.prepare("SELECT COUNT(*) AS cnt FROM sync_outbox WHERE table_name = 'payments'").get() as { cnt: number }).cnt;

    assert.equal(paymentsAfter, paymentsBefore, 'payment row rolled back');
    assert.equal(auditAfter, auditBefore, 'audit row rolled back');
    assert.equal(outboxAfter, 0, 'outbox row rolled back');
  });
});

// Helper: a local clock reference for the rollback test
const clock = new FixedClock('2026-08-01T10:00:00.000Z');
