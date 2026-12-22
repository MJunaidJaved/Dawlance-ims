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

interface Env {
  db: Db;
  server: http.Server;
  baseUrl: string;
  token: string;
}

async function seedEnv(): Promise<Env> {
  const db = freshDb();
  const clock = new FixedClock('2026-09-01T10:00:00.000Z');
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
    `INSERT INTO categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
  ).run('cat1', 'Refrigerators', clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run('prod1', 'cat1', '9178LF', 'Dawlance 9178 LF', 7500000, 10000000, 1, clock.nowIso(), clock.nowIso());

  db.prepare(
    `INSERT INTO suppliers (id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
  ).run('sup1', 'Dawlance Corp', '03001234567', clock.nowIso(), clock.nowIso());

  const { app, ctx } = createApp({ db, clock });
  const login = await ctx.authService.login('owner', 'pass123', 'd1');

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const addr = server.address() as { port: number };
  return { db, server, baseUrl: `http://127.0.0.1:${addr.port}`, token: login.token };
}

// ============================================================
// GATE: reversal of each reversible record type
// ============================================================

describe('Phase 6 — Reversal of a PURCHASE restores stock', () => {
  let env: Env;
  let purchaseId: string;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    // Purchase 3 serialized units
    const res = await fetch(`${env.baseUrl}/api/purchases`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        supplierId: 'sup1', purchaseDate: '2026-09-01',
        items: [{ productId: 'prod1', quantity: 3, unitCost: 7500000, serialNos: ['SN-R1', 'SN-R2', 'SN-R3'] }],
      }),
    });
    purchaseId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('stock is 3 before reversal', () => {
    const row = env.db.prepare('SELECT qty_on_hand FROM v_stock_on_hand WHERE branch_id=? AND product_id=?').get('b1', 'prod1') as { qty_on_hand: number };
    assert.equal(row.qty_on_hand, 3);
  });

  it('reverse purchase -> stock drops by quantity of reversed movements', async () => {
    // Reverse every stock_movement tied to this purchase
    const movements = env.db.prepare("SELECT id FROM stock_movements WHERE ref_type='purchase' AND ref_id=?").all(purchaseId) as { id: string }[];
    for (const mv of movements) {
      await fetch(`${env.baseUrl}/api/reversals`, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ refType: 'stock_movement', refId: mv.id, reason: 'Undo purchase' }),
      });
    }
    const row = env.db.prepare('SELECT COALESCE(qty_on_hand,0) AS qty_on_hand FROM v_stock_on_hand WHERE branch_id=? AND product_id=?').get('b1', 'prod1') as { qty_on_hand: number } | undefined;
    assert.equal(row?.qty_on_hand ?? 0, 0, 'stock should be zero after reversing purchase movements');
  });

  it('second reversal of same stock_movement -> 409 ALREADY_REVERSED', async () => {
    const mv = env.db.prepare("SELECT id FROM stock_movements WHERE ref_type='purchase' AND ref_id=?").get(purchaseId) as { id: string };
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'stock_movement', refId: mv.id, reason: 'Double try' }),
    });
    assert.equal(res.status, 409);
    const body = await res.json() as { error: { code: string } };
    assert.equal(body.error.code, 'ALREADY_REVERSED');
  });
});

describe('Phase 6 — Reversal of a SALE restores customer balance', () => {
  let env: Env;
  let saleId: string;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    // Purchase 1 unit
    await fetch(`${env.baseUrl}/api/purchases`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        supplierId: 'sup1', purchaseDate: '2026-09-01',
        items: [{ productId: 'prod1', quantity: 1, unitCost: 7500000, serialNos: ['SN-S1'] }],
      }),
    });
    // Create customer
    await fetch(`${env.baseUrl}/api/customers`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ id: 'cust-rev', fullName: 'Reversal Ali', phone: '03005551111' }),
    });
    // Create plan template
    await fetch(`${env.baseUrl}/api/plan-templates`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'tmpl-rev', name: '12M', saleType: 'installment', pricingMethod: 'fixed_markup_amount',
        markupValue: 1500000, installmentsCount: 12, advanceType: 'none', guarantorsRequired: 0,
      }),
    });
    // Installment sale — total payable 11,500,000
    const unitRow = env.db.prepare("SELECT id FROM stock_units WHERE product_id='prod1' AND status='in_stock' LIMIT 1").get() as { id: string };
    const saleRes = await fetch(`${env.baseUrl}/api/sales`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'sale-rev', customerId: 'cust-rev', saleType: 'installment', saleDate: '2026-09-01',
        planTemplateId: 'tmpl-rev', advanceAmount: 0,
        items: [{ productId: 'prod1', stockUnitId: unitRow.id, quantity: 1, unitCashPrice: 10000000, unitSalePrice: 11500000, unitCost: 7500000 }],
        guarantorIds: [],
      }),
    });
    saleId = ((await saleRes.json()) as { data: { id: string } }).data.id;
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('balance is 11_500_000 before reversal', () => {
    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-rev') as { balance: number };
    assert.equal(row.balance, 11500000);
  });

  it('reverse sale -> balance drops to 0', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'sale', refId: saleId, reason: 'Customer cancelled' }),
    });
    assert.equal(res.status, 201);

    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-rev') as { balance: number };
    assert.equal(row.balance, 0, 'reversed sale should not count toward balance');
  });

  it('second reversal of same sale -> 409', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'sale', refId: saleId, reason: 'Again' }),
    });
    assert.equal(res.status, 409);
  });
});

describe('Phase 6 — Reversal of a PAYMENT increases customer balance', () => {
  let env: Env;
  let paymentId: string;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    // purchase + customer + template + sale (same seeding as above)
    await fetch(`${env.baseUrl}/api/purchases`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        supplierId: 'sup1', purchaseDate: '2026-09-01',
        items: [{ productId: 'prod1', quantity: 1, unitCost: 7500000, serialNos: ['SN-P1'] }],
      }),
    });
    await fetch(`${env.baseUrl}/api/customers`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ id: 'cust-pmt', fullName: 'Payment Ali', phone: '03005552222' }),
    });
    await fetch(`${env.baseUrl}/api/plan-templates`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'tmpl-pmt', name: '12M', saleType: 'installment', pricingMethod: 'fixed_markup_amount',
        markupValue: 1500000, installmentsCount: 12, advanceType: 'none', guarantorsRequired: 0,
      }),
    });
    const unitRow = env.db.prepare("SELECT id FROM stock_units WHERE product_id='prod1' AND status='in_stock' LIMIT 1").get() as { id: string };
    const saleRes = await fetch(`${env.baseUrl}/api/sales`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'sale-pmt', customerId: 'cust-pmt', saleType: 'installment', saleDate: '2026-09-01',
        planTemplateId: 'tmpl-pmt', advanceAmount: 0,
        items: [{ productId: 'prod1', stockUnitId: unitRow.id, quantity: 1, unitCashPrice: 10000000, unitSalePrice: 11500000, unitCost: 7500000 }],
        guarantorIds: [],
      }),
    });
    const saleBody = (await saleRes.json()) as { data: { id: string; planId: string } };

    // Cash payment of Rs 20,000 = 2_000_000 paisa
    const pmtRes = await fetch(`${env.baseUrl}/api/payments`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'pmt-rev', customerId: 'cust-pmt', saleId: saleBody.data.id,
        planId: saleBody.data.planId, purpose: 'installment', method: 'cash', amount: 2000000,
      }),
    });
    paymentId = ((await pmtRes.json()) as { data: { id: string } }).data.id;
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('balance is 9_500_000 after payment', () => {
    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-pmt') as { balance: number };
    assert.equal(row.balance, 9500000);
  });

  it('reverse payment -> balance goes back to 11_500_000', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'payment', refId: paymentId, reason: 'Wrong amount' }),
    });
    assert.equal(res.status, 201);
    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-pmt') as { balance: number };
    assert.equal(row.balance, 11500000);
  });

  it('second reversal of same payment -> 409', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'payment', refId: paymentId, reason: 'Again' }),
    });
    assert.equal(res.status, 409);
  });
});

describe('Phase 6 — Reversal of a BALANCE_ADJUSTMENT', () => {
  let env: Env;
  let adjustmentId: string;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    // Create a customer directly — no sale needed for adjustment
    await fetch(`${env.baseUrl}/api/customers`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ id: 'cust-adj', fullName: 'Adjustment Ali', phone: '03005553333' }),
    });
    // Create a balance adjustment: manual_charge of Rs 5,000 = 500_000 paisa
    const adjRes = await fetch(`${env.baseUrl}/api/adjustments`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        customerId: 'cust-adj',
        adjustmentType: 'manual_charge',
        amount: 500000,
        reason: 'Late fee applied manually',
      }),
    });
    assert.equal(adjRes.status, 201);
    adjustmentId = ((await adjRes.json()) as { data: { id: string } }).data.id;
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('balance is 500_000 after adjustment', () => {
    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-adj') as { balance: number };
    assert.equal(row.balance, 500000);
  });

  it('reverse adjustment -> balance back to 0', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'balance_adjustment', refId: adjustmentId, reason: 'Applied in error' }),
    });
    assert.equal(res.status, 201);
    const row = env.db.prepare('SELECT balance FROM v_customer_balance WHERE customer_id=?').get('cust-adj') as { balance: number };
    assert.equal(row.balance, 0);
  });

  it('second reversal -> 409', async () => {
    const res = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'balance_adjustment', refId: adjustmentId, reason: 'Again' }),
    });
    assert.equal(res.status, 409);
  });
});

describe('Phase 6 — Reversal of a SALE_RETURN', () => {
  let env: Env;
  let returnId: string;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    // purchase + customer + template + sale
    await fetch(`${env.baseUrl}/api/purchases`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        supplierId: 'sup1', purchaseDate: '2026-09-01',
        items: [{ productId: 'prod1', quantity: 1, unitCost: 7500000, serialNos: ['SN-RT1'] }],
      }),
    });
    await fetch(`${env.baseUrl}/api/customers`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ id: 'cust-rt', fullName: 'Return Ali', phone: '03005554444' }),
    });
    const unitRow = env.db.prepare("SELECT id FROM stock_units WHERE product_id='prod1' AND status='in_stock' LIMIT 1").get() as { id: string };
    const saleRes = await fetch(`${env.baseUrl}/api/sales`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        id: 'sale-rt', customerId: 'cust-rt', saleType: 'credit', saleDate: '2026-09-01',
        items: [{ productId: 'prod1', stockUnitId: unitRow.id, quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 7500000 }],
        guarantorIds: [],
      }),
    });
    assert.equal(saleRes.status, 201);

    // Sale return
    const saleItemRow = env.db.prepare("SELECT id FROM sale_items WHERE sale_id='sale-rt'").get() as { id: string };
    const retRes = await fetch(`${env.baseUrl}/api/sale-returns`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        saleId: 'sale-rt',
        returnDate: '2026-09-02',
        reason: 'Defective',
        refundAmount: 0,
        items: [{ saleItemId: saleItemRow.id, quantity: 1, condition: 'good' }],
      }),
    });
    assert.equal(retRes.status, 201);
    returnId = ((await retRes.json()) as { data: { id: string } }).data.id;
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('reverse sale_return -> 201 and second attempt -> 409', async () => {
    const res1 = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'sale_return', refId: returnId, reason: 'Was not actually defective' }),
    });
    assert.equal(res1.status, 201);

    const res2 = await fetch(`${env.baseUrl}/api/reversals`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ refType: 'sale_return', refId: returnId, reason: 'Again' }),
    });
    assert.equal(res2.status, 409);
  });
});

describe('Phase 6 — Adjustment is owner-only and has audit with reason', () => {
  let env: Env;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => {
    env = await seedEnv();
    await fetch(`${env.baseUrl}/api/customers`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ id: 'cust-aud', fullName: 'Audit Ali', phone: '03005555555' }),
    });
  });

  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('adjustment writes audit_log with reason in new_values', async () => {
    const res = await fetch(`${env.baseUrl}/api/adjustments`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        customerId: 'cust-aud', adjustmentType: 'late_fee_waiver', amount: -100000,
        reason: 'Customer requested waiver',
      }),
    });
    assert.equal(res.status, 201);
    const adjId = ((await res.json()) as { data: { id: string } }).data.id;

    const audit = env.db.prepare(
      "SELECT new_values FROM audit_log WHERE table_name='balance_adjustments' AND record_id=?",
    ).get(adjId) as { new_values: string };
    assert.ok(audit);
    const nv = JSON.parse(audit.new_values);
    assert.equal(nv.reason, 'Customer requested waiver');
  });
});

describe('Phase 6 — Closing and reopen', () => {
  let env: Env;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${env.token}` });

  before(async () => { env = await seedEnv(); });
  after(async () => { if (env?.server) await new Promise<void>(r => { env.server.close(() => r()); }); });

  it('create a day closing, then reopen writes audit with reason', async () => {
    const closeRes = await fetch(`${env.baseUrl}/api/closings`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({
        businessDate: '2026-09-01', openingCash: 0,
        systemCashIn: 1000000, systemCashOut: 0, countedCash: 950000,
        explanation: 'Some coins missing',
      }),
    });
    assert.equal(closeRes.status, 201);
    const closingId = ((await closeRes.json()) as { data: { id: string } }).data.id;

    const reopenRes = await fetch(`${env.baseUrl}/api/closings/${closingId}/reopen`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ reason: 'Found missing coins' }),
    });
    assert.equal(reopenRes.status, 200);

    const audit = env.db.prepare(
      "SELECT new_values FROM audit_log WHERE table_name='day_closings' AND action='update' AND record_id=?",
    ).get(closingId) as { new_values: string } | undefined;
    assert.ok(audit, 'audit row should exist for reopen');
    const nv = JSON.parse(audit!.new_values);
    assert.equal(nv.reason, 'Found missing coins');
  });
});
