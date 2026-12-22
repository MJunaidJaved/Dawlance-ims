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

describe('Phase 3 — Product CRUD + audit_log', () => {
  let server: http.Server;
  let baseUrl: string;
  let token: string;
  let db: Db;
  let categoryId: string;
  let productId: string;

  before(async () => {
    db = freshDb();
    const clock = new FixedClock('2026-06-15T12:00:00.000Z');
    const hasher = new Pbkdf2Hasher();

    // Seed branch, device, owner role, owner user
    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b1', 'B1', 'Main', clock.nowIso(), clock.nowIso());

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

  it('POST /api/categories — create a category', async () => {
    const res = await fetch(`${baseUrl}/api/categories`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ name: 'Refrigerators' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string } };
    categoryId = body.data.id;
    assert.ok(categoryId);
  });

  it('POST /api/products — create a product', async () => {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        categoryId,
        modelCode: '9178 LF',
        name: 'Dawlance 9178 LF',
        costPrice: 7500000,
        cashPrice: 8500000,
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as { data: { id: string } };
    productId = body.data.id;
    assert.ok(productId);
  });

  it('GET /api/products/:id — read the product back', async () => {
    const res = await fetch(`${baseUrl}/api/products/${productId}`, { headers: headers() });
    assert.equal(res.status, 200);
    const body = await res.json() as { data: { model_code: string; cash_price: number; is_active: number } };
    assert.equal(body.data.model_code, '9178 LF');
    assert.equal(body.data.cash_price, 8500000);
    assert.equal(body.data.is_active, 1);
  });

  it('GET /api/products — list all products', async () => {
    const res = await fetch(`${baseUrl}/api/products`, { headers: headers() });
    assert.equal(res.status, 200);
    const body = await res.json() as { data: Array<{ id: string }> };
    assert.equal(body.data.length, 1);
  });

  it('PUT /api/products/:id — update the product', async () => {
    const res = await fetch(`${baseUrl}/api/products/${productId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ name: 'Dawlance 9178 LF Chrome', cashPrice: 8800000 }),
    });
    assert.equal(res.status, 200);
  });

  it('audit_log has before/after JSON for the update', () => {
    const rows = db.prepare(
      `SELECT * FROM audit_log WHERE table_name = 'products' AND record_id = ? AND action = 'update'`,
    ).all(productId) as Array<{ old_values: string; new_values: string }>;
    assert.equal(rows.length, 1);

    const old = JSON.parse(rows[0]!.old_values) as { name: string; cash_price: number };
    const nw = JSON.parse(rows[0]!.new_values) as { name: string; cash_price: number };
    assert.equal(old.name, 'Dawlance 9178 LF');
    assert.equal(old.cash_price, 8500000);
    assert.equal(nw.name, 'Dawlance 9178 LF Chrome');
    assert.equal(nw.cash_price, 8800000);
  });

  it('PUT /api/products/:id — soft delete via is_active = false', async () => {
    const res = await fetch(`${baseUrl}/api/products/${productId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(res.status, 200);

    const get = await fetch(`${baseUrl}/api/products/${productId}`, { headers: headers() });
    assert.equal(get.status, 200);
    const body = await get.json() as { data: { is_active: number } };
    assert.equal(body.data.is_active, 0);
  });

  it('DELETE /api/products/:id — full soft delete (deleted_at set)', async () => {
    // Re-activate first so we can soft-delete
    await fetch(`${baseUrl}/api/products/${productId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ isActive: true }),
    });

    const res = await fetch(`${baseUrl}/api/products/${productId}`, {
      method: 'DELETE',
      headers: headers(),
    });
    assert.equal(res.status, 200);

    // Product no longer in list
    const list = await fetch(`${baseUrl}/api/products`, { headers: headers() });
    const body = await list.json() as { data: Array<{ id: string }> };
    assert.equal(body.data.length, 0);
  });

  it('audit_log has a soft_delete entry', () => {
    const rows = db.prepare(
      `SELECT * FROM audit_log WHERE table_name = 'products' AND record_id = ? AND action = 'soft_delete'`,
    ).all(productId) as Array<{ old_values: string; new_values: string | null }>;
    assert.equal(rows.length, 1);
    assert.ok(rows[0]!.old_values);
  });

  it('audit_log has an insert entry for the create', () => {
    const rows = db.prepare(
      `SELECT * FROM audit_log WHERE table_name = 'products' AND record_id = ? AND action = 'insert'`,
    ).all(productId) as Array<{ new_values: string }>;
    assert.equal(rows.length, 1);
    const nw = JSON.parse(rows[0]!.new_values) as { model_code: string };
    assert.equal(nw.model_code, '9178 LF');
  });
});
