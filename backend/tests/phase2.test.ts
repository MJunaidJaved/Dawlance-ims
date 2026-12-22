import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { SettingRepository } from '../src/repositories/setting.repository.js';
import { SettingsResolver } from '../src/services/settings.resolver.js';
import { createApp } from '../src/app.js';
import { FixedClock } from '../src/utils/dates.js';
import http from 'node:http';
import type { Db } from '../src/db/connection.js';

import { fileURLToPath } from 'node:url';
const MIGRATION_DIR = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

function freshDb(): Db {
  const db = new Database(':memory:') as Db;
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db, MIGRATION_DIR, () => new Date().toISOString());
  return db;
}

// ---------- SettingsResolver ----------

describe('SettingsResolver', () => {
  let db: Db;
  let repo: SettingRepository;
  let resolver: SettingsResolver;
  const now = '2026-01-01T00:00:00.000Z';

  before(() => {
    db = freshDb();
    repo = new SettingRepository(db);
    resolver = new SettingsResolver(repo);

    // Seed settings at different scopes
    repo.upsert({
      id: 'set-1', scope_type: 'company', scope_id: null,
      key: 'payment.allocation_order', value: '"late_fee_first"',
      updated_by: null, created_at: now, updated_at: now,
    });
    repo.upsert({
      id: 'set-2', scope_type: 'branch', scope_id: 'branch-1',
      key: 'payment.allocation_order', value: '"principal_first"',
      updated_by: null, created_at: now, updated_at: now,
    });
    repo.upsert({
      id: 'set-3', scope_type: 'category', scope_id: 'cat-1',
      key: 'payment.allocation_order', value: '"category_override"',
      updated_by: null, created_at: now, updated_at: now,
    });
    repo.upsert({
      id: 'set-4', scope_type: 'product', scope_id: 'prod-1',
      key: 'payment.allocation_order', value: '"product_override"',
      updated_by: null, created_at: now, updated_at: now,
    });
  });

  it('(a) picks the most specific scope — product > category > branch > company', () => {
    // Product scope wins when all present
    const val = resolver.resolve('payment.allocation_order', {
      branchId: 'branch-1',
      categoryId: 'cat-1',
      productId: 'prod-1',
    });
    assert.equal(val, '"product_override"');
  });

  it('(a) falls back to category when product scope absent', () => {
    const val = resolver.resolve('payment.allocation_order', {
      branchId: 'branch-1',
      categoryId: 'cat-1',
    });
    assert.equal(val, '"category_override"');
  });

  it('(a) falls back to branch when category scope absent', () => {
    const val = resolver.resolve('payment.allocation_order', {
      branchId: 'branch-1',
    });
    assert.equal(val, '"principal_first"');
  });

  it('(a) falls back to company when only company scope set', () => {
    const val = resolver.resolve('payment.allocation_order', {});
    assert.equal(val, '"late_fee_first"');
  });

  it('(b) missing key returns undefined — no silent default', () => {
    const val = resolver.resolve('nonexistent.key', {
      branchId: 'branch-1',
      categoryId: 'cat-1',
      productId: 'prod-1',
    });
    assert.equal(val, undefined);
  });

  it('(b) missing key returns undefined even with no scope', () => {
    const val = resolver.resolve('nonexistent.key', {});
    assert.equal(val, undefined);
  });
});

// ---------- PermissionGuard ----------

describe('PermissionGuard — owner-only 403', () => {
  let server: http.Server;
  let baseUrl: string;
  let ownerToken: string;
  let salespersonToken: string;

  before(async () => {
    const db = freshDb();
    const clock = new FixedClock('2026-06-15T12:00:00.000Z');

    // Insert a branch
    db.prepare(
      `INSERT INTO branches (id, code, name, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
    ).run('b1', 'B1', 'Main', clock.nowIso(), clock.nowIso());

    // Insert a device
    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`,
    ).run('d1', 'b1', 'PC1', 'Test PC', clock.nowIso(), clock.nowIso());

    // Owner role — has all permissions including owner-only ones
    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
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

    // Salesperson role — has setting.read but NOT setting.write (owner-only)
    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`,
    ).run(
      'role-sales', 'Salesperson',
      JSON.stringify(['sale.create', 'sale.read', 'customer.create', 'customer.read', 'setting.read']),
      clock.nowIso(), clock.nowIso(),
    );

    // Owner user
    const { Pbkdf2Hasher } = await import('../src/utils/password.js');
    const hasher = new Pbkdf2Hasher();
    const ownerHash = hasher.hash('owner123');
    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    ).run('u-owner', 'The Owner', 'owner', ownerHash, 'role-owner', clock.nowIso(), clock.nowIso());

    // Salesperson user
    const salesHash = hasher.hash('sales123');
    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
    ).run('u-sales', 'A Salesperson', 'salesperson', salesHash, 'role-sales', clock.nowIso(), clock.nowIso());

    const { app, ctx } = createApp({ db, clock });

    // Login both users
    const loginOwner = await ctx.authService.login('owner', 'owner123', 'd1');
    ownerToken = loginOwner.token;

    const loginSales = await ctx.authService.login('salesperson', 'sales123', 'd1');
    salespersonToken = loginSales.token;

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
  });

  it('(c) non-owner role is refused an owner-only permission with 403 PERMISSION_DENIED', async () => {
    // setting.write is owner-only. Salesperson should get 403.
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${salespersonToken}`,
      },
      body: JSON.stringify({
        scopeType: 'company',
        scopeId: null,
        key: 'test.key',
        value: '"test"',
      }),
    });
    assert.equal(res.status, 403);
    const body = await res.json() as { error: { code: string } };
    assert.equal(body.error.code, 'PERMISSION_DENIED');
  });

  it('(c) owner role IS allowed an owner-only permission', async () => {
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        scopeType: 'company',
        scopeId: null,
        key: 'test.key',
        value: '"test"',
      }),
    });
    assert.equal(res.status, 200);
  });

  it('(c) unauthenticated request gets 401', async () => {
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scopeType: 'company',
        scopeId: null,
        key: 'test.key',
        value: '"test"',
      }),
    });
    assert.equal(res.status, 401);
  });

  it('(c) salesperson can read settings (non-owner permission)', async () => {
    const res = await fetch(`${baseUrl}/api/settings/resolve?key=test.key`, {
      headers: { Authorization: `Bearer ${salespersonToken}` },
    });
    assert.equal(res.status, 200);
  });
});
