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

describe('Phase 4 — Inventory: purchase, transfer, v_stock_on_hand', () => {
  let server: http.Server;
  let baseUrl: string;
  let tokenB1: string;
  let tokenB2: string;
  let db: Db;
  let supplierId: string;
  let productId: string;
  let transferId: string;

  before(async () => {
    db = freshDb();
    const clock = new FixedClock('2026-06-15T12:00:00.000Z');
    const hasher = new Pbkdf2Hasher();

    // Seed two branches
    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b1', 'B1', 'Branch One', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b2', 'B2', 'Branch Two', clock.nowIso(), clock.nowIso());

    // Seed two devices (one per branch)
    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
    ).run('d1', 'b1', 'PC1', 'PC at B1', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
    ).run('d2', 'b2', 'PC2', 'PC at B2', clock.nowIso(), clock.nowIso());

    // Owner role with all permissions
    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run(
      'role-owner', 'Owner',
      JSON.stringify([
        'user.manage', 'role.manage', 'branch.manage', 'device.manage', 'device.revoke',
        'setting.read', 'setting.write', 'category.manage', 'product.manage',
        'supplier.manage', 'purchase.create', 'purchase.read', 'inventory.read',
        'inventory.adjust', 'transfer.create', 'transfer.receive', 'customer.create',
        'customer.read', 'customer.update', 'guarantor.manage', 'plan_template.manage',
        'sale.create', 'sale.read', 'sale_return.create', 'installment.read',
        'installment.restructure', 'payment.create', 'payment.read', 'payment.verify',
        'adjustment.create', 'reversal.create', 'repossession.create', 'closing.create',
        'closing.reopen', 'import.run', 'report.read',
      ]),
      clock.nowIso(), clock.nowIso(),
    );

    // Owner user (all_branches = 1 so they can log into either device)
    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    ).run('u-owner', 'The Owner', 'owner', hasher.hash('pass123'), 'role-owner', clock.nowIso(), clock.nowIso());

    // Category and product
    db.prepare(
      `INSERT INTO categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
    ).run('cat1', 'Refrigerators', clock.nowIso(), clock.nowIso());

    db.prepare(
      `INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run('prod1', 'cat1', '9178LF', 'Dawlance 9178 LF', 7500000, 8500000, 1, clock.nowIso(), clock.nowIso());
    productId = 'prod1';

    // Supplier
    db.prepare(
      `INSERT INTO suppliers (id, name, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('sup1', 'Dawlance Corp', '03001234567', clock.nowIso(), clock.nowIso());
    supplierId = 'sup1';

    const { app, ctx } = createApp({ db, clock });

    // Login at branch 1
    const loginB1 = await ctx.authService.login('owner', 'pass123', 'd1');
    tokenB1 = loginB1.token;

    // Login at branch 2
    const loginB2 = await ctx.authService.login('owner', 'pass123', 'd2');
    tokenB2 = loginB2.token;

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  });

  const headersB1 = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenB1}`,
  });

  const headersB2 = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenB2}`,
  });

  it('purchase 5 serialized units at branch 1', async () => {
    const res = await fetch(`${baseUrl}/api/purchases`, {
      method: 'POST',
      headers: headersB1(),
      body: JSON.stringify({
        supplierId,
        purchaseDate: '2026-06-15',
        items: [{
          productId,
          quantity: 5,
          unitCost: 7500000,
          serialNos: ['SN001', 'SN002', 'SN003', 'SN004', 'SN005'],
        }],
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string; purchaseNo: string } };
    assert.ok(body.data.id);
    assert.ok(body.data.purchaseNo);
  });

  it('v_stock_on_hand shows 5 at branch 1 after purchase', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/stock?branchId=b1&productId=${productId}`, {
      headers: headersB1(),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { data: { qtyOnHand: number } };
    assert.equal(body.data.qtyOnHand, 5);
  });

  it('send transfer of 2 serialized units from branch 1 to branch 2', async () => {
    // Find 2 stock unit IDs
    const units = db.prepare(
      'SELECT id FROM stock_units WHERE product_id = ? AND current_branch_id = ? AND status = ? LIMIT 2',
    ).all(productId, 'b1', 'in_stock') as Array<{ id: string }>;
    assert.equal(units.length, 2);

    const res = await fetch(`${baseUrl}/api/transfers`, {
      method: 'POST',
      headers: headersB1(),
      body: JSON.stringify({
        toBranchId: 'b2',
        items: units.map(u => ({
          productId,
          stockUnitId: u.id,
          quantity: 1,
        })),
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string; transferNo: string } };
    assert.ok(body.data.id);
    transferId = body.data.id;
  });

  it('v_stock_on_hand at branch 1 is 3 after transfer out (in-transit belongs to neither)', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/stock?branchId=b1&productId=${productId}`, {
      headers: headersB1(),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { data: { qtyOnHand: number } };
    assert.equal(body.data.qtyOnHand, 3);
  });

  it('v_stock_on_hand at branch 2 is 0 before receive', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/stock?branchId=b2&productId=${productId}`, {
      headers: headersB2(),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { data: { qtyOnHand: number } };
    assert.equal(body.data.qtyOnHand, 0);
  });

  it('receive transfer at branch 2', async () => {
    const res = await fetch(`${baseUrl}/api/transfers/${transferId}/receive`, {
      method: 'POST',
      headers: headersB2(),
    });
    assert.equal(res.status, 200);
  });

  it('v_stock_on_hand: branch 1 = 3, branch 2 = 2 after receive', async () => {
    const resB1 = await fetch(`${baseUrl}/api/inventory/stock?branchId=b1&productId=${productId}`, {
      headers: headersB1(),
    });
    assert.equal(resB1.status, 200);
    const bodyB1 = await resB1.json() as { data: { qtyOnHand: number } };
    assert.equal(bodyB1.data.qtyOnHand, 3);

    const resB2 = await fetch(`${baseUrl}/api/inventory/stock?branchId=b2&productId=${productId}`, {
      headers: headersB2(),
    });
    assert.equal(resB2.status, 200);
    const bodyB2 = await resB2.json() as { data: { qtyOnHand: number } };
    assert.equal(bodyB2.data.qtyOnHand, 2);
  });
});

describe('Phase 4 — Unavailable stock is refused with no partial rows', () => {
  let server: http.Server;
  let baseUrl: string;
  let token: string;
  let db: Db;
  let productId: string;

  before(async () => {
    db = freshDb();
    const clock = new FixedClock('2026-07-01T10:00:00.000Z');
    const hasher = new Pbkdf2Hasher();

    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b1', 'B1', 'Main', clock.nowIso(), clock.nowIso());
    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b2', 'B2', 'Other', clock.nowIso(), clock.nowIso());

    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
    ).run('d1', 'b1', 'PC1', 'Test PC', clock.nowIso(), clock.nowIso());

    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run(
      'role-owner', 'Owner',
      JSON.stringify([
        'user.manage', 'role.manage', 'branch.manage', 'device.manage', 'device.revoke',
        'setting.read', 'setting.write', 'category.manage', 'product.manage',
        'supplier.manage', 'purchase.create', 'purchase.read', 'inventory.read',
        'inventory.adjust', 'transfer.create', 'transfer.receive', 'customer.create',
        'customer.read', 'customer.update', 'guarantor.manage', 'plan_template.manage',
        'sale.create', 'sale.read', 'sale_return.create', 'installment.read',
        'installment.restructure', 'payment.create', 'payment.read', 'payment.verify',
        'adjustment.create', 'reversal.create', 'repossession.create', 'closing.create',
        'closing.reopen', 'import.run', 'report.read',
      ]),
      clock.nowIso(), clock.nowIso(),
    );

    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    ).run('u-owner', 'The Owner', 'owner', hasher.hash('pass123'), 'role-owner', clock.nowIso(), clock.nowIso());

    db.prepare(
      `INSERT INTO categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
    ).run('cat1', 'Washing Machines', clock.nowIso(), clock.nowIso());

    db.prepare(
      `INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run('prod1', 'cat1', 'DW500', 'Dawlance DW500', 5000000, 6000000, 0, clock.nowIso(), clock.nowIso());
    productId = 'prod1';

    db.prepare(
      `INSERT INTO suppliers (id, name, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('sup1', 'Dawlance Corp', '03001234567', clock.nowIso(), clock.nowIso());

    const { app, ctx } = createApp({ db, clock });
    const login = await ctx.authService.login('owner', 'pass123', 'd1');
    token = login.token;

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  });

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  });

  it('purchase 2 non-serialized units', async () => {
    const res = await fetch(`${baseUrl}/api/purchases`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        supplierId: 'sup1',
        purchaseDate: '2026-07-01',
        items: [{ productId, quantity: 2, unitCost: 5000000 }],
      }),
    });
    assert.equal(res.status, 201);

    const stock = await fetch(`${baseUrl}/api/inventory/stock?branchId=b1&productId=${productId}`, {
      headers: headers(),
    });
    const body = await stock.json() as { data: { qtyOnHand: number } };
    assert.equal(body.data.qtyOnHand, 2);
  });

  it('transfer of 3 (more than available 2) is refused', async () => {
    const res = await fetch(`${baseUrl}/api/transfers`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        toBranchId: 'b2',
        items: [{ productId, quantity: 3 }],
      }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: { code: string } };
    assert.equal(body.error.code, 'INSUFFICIENT_STOCK');
  });

  it('no partial rows left after refused transfer', () => {
    const transfers = db.prepare('SELECT COUNT(*) AS cnt FROM stock_transfers').get() as { cnt: number };
    assert.equal(transfers.cnt, 0, 'no stock_transfers row should exist');

    const transferItems = db.prepare('SELECT COUNT(*) AS cnt FROM stock_transfer_items').get() as { cnt: number };
    assert.equal(transferItems.cnt, 0, 'no stock_transfer_items row should exist');

    const movements = db.prepare(
      "SELECT COUNT(*) AS cnt FROM stock_movements WHERE movement_type = 'transfer_out'",
    ).get() as { cnt: number };
    assert.equal(movements.cnt, 0, 'no transfer_out movements should exist');

    const stock = db.prepare(
      'SELECT qty_on_hand FROM v_stock_on_hand WHERE branch_id = ? AND product_id = ?',
    ).get('b1', productId) as { qty_on_hand: number };
    assert.equal(stock.qty_on_hand, 2, 'stock unchanged at 2');
  });
});
