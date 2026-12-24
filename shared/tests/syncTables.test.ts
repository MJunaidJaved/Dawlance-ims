import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNCED_TABLES, isSynced, isAppendOnly, syncTableRank, LOCAL_ONLY_TABLES } from '../src/syncTables.js';

test('every append-only table is synced, and no table is both synced and local-only', () => {
  for (const t of ['sales', 'sale_items', 'payments', 'stock_movements', 'reversals', 'audit_log']) {
    assert.ok(isSynced(t) && isAppendOnly(t), t);
  }
  for (const t of LOCAL_ONLY_TABLES) assert.equal(isSynced(t), false, t);
  assert.equal(new Set(SYNCED_TABLES).size, SYNCED_TABLES.length, 'no duplicates');
});

test('parents come before their children so a batch applies without foreign-key misses', () => {
  const before = (parent: string, child: string) => assert.ok(syncTableRank(parent) < syncTableRank(child), `${parent} before ${child}`);
  before('sales', 'sale_items'); before('sales', 'installment_plans'); before('installment_plans', 'installment_schedule');
  before('sales', 'payments'); before('payments', 'payment_verifications'); before('products', 'stock_movements');
  before('customers', 'sales'); before('users', 'sales'); before('devices', 'payments'); before('sales', 'sale_returns');
  before('sale_returns', 'sale_return_items'); before('stock_transfers', 'stock_transfer_items'); before('branches', 'devices');
  assert.equal(syncTableRank('not_a_table'), SYNCED_TABLES.length);
});

test('table names match the real schema (transfers, day closings, expenses)', () => {
  for (const t of ['stock_transfers', 'stock_transfer_items', 'day_closings', 'expenses']) assert.ok(isSynced(t), t);
  for (const t of ['transfers', 'transfer_items', 'closings']) assert.equal(isSynced(t), false, t);
});
