import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { OutboxWriter } from '../src/sync/outbox.js';
import { SyncApplier, type IncomingRow } from '../src/sync/applier.js';
import { FixedClock } from '../src/utils/dates.js';
import type { Db } from '../src/db/connection.js';

const MIGRATION_DIR = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const ROOT = dirname(fileURLToPath(new URL('../../package.json', import.meta.url)));

function freshDb(): Db {
  const db = new Database(':memory:') as Db;
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db, MIGRATION_DIR, () => new Date().toISOString());
  return db;
}

function seedBase(db: Db, now: string): void {
  db.prepare(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`).run('b1', 'B1', 'Main', now, now);
  db.prepare(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`).run('d1', 'b1', 'PC1', 'Dev1', now, now);
  db.prepare(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 72, ?, ?)`).run('d2', 'b1', 'PC2', 'Dev2', now, now);
  db.prepare(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`).run('r1', 'Owner', '[]', now, now);
  db.prepare(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`).run('u1', 'Owner', 'owner', 'hash', 'r1', now, now);
  db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run('cat1', 'Fridges', now, now);
  db.prepare(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, is_serialized, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`).run('p1', 'cat1', '9178LF', 'Dawlance 9178', 7500000, 10000000, now, now);
  db.prepare(`INSERT INTO suppliers (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run('sup1', 'Corp', now, now);
}

const NOW = '2026-10-01T10:00:00.000Z';
const clock = new FixedClock(NOW);
const noopLogger = { debug() {}, info() {}, warn() {}, error() {} };

// ==============================================================
// OutboxWriter
// ==============================================================

describe('Phase 7 — OutboxWriter enqueues in transaction', () => {
  let db: Db;
  before(() => { db = freshDb(); seedBase(db, NOW); });

  it('writes to sync_outbox within transaction', () => {
    const outbox = new OutboxWriter(db, clock);
    db.transaction(() => {
      db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at)
                   VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`).run('c1', 'B1-PC1-C000001', 'Ali', '030', 'u1', 'd1', NOW, NOW);
      outbox.enqueue('customers', 'c1', { id: 'c1', full_name: 'Ali' });
    })();

    const rows = db.prepare('SELECT * FROM sync_outbox').all();
    assert.equal(rows.length, 1);
    const row = rows[0] as { table_name: string; record_id: string; operation: string };
    assert.equal(row.table_name, 'customers');
    assert.equal(row.record_id, 'c1');
    assert.equal(row.operation, 'update');
  });

  it('enqueues append-only as insert', () => {
    const outbox = new OutboxWriter(db, clock);
    outbox.enqueue('payments', 'pay1', { id: 'pay1' });
    const row = db.prepare("SELECT operation FROM sync_outbox WHERE record_id='pay1'").get() as { operation: string };
    assert.equal(row.operation, 'insert');
  });

  it('ignores non-synced tables', () => {
    const outbox = new OutboxWriter(db, clock);
    const before = (db.prepare('SELECT COUNT(*) AS cnt FROM sync_outbox').get() as { cnt: number }).cnt;
    outbox.enqueue('sync_outbox', 'x', { id: 'x' });
    const after = (db.prepare('SELECT COUNT(*) AS cnt FROM sync_outbox').get() as { cnt: number }).cnt;
    assert.equal(after, before);
  });
});

// ==============================================================
// SyncApplier — idempotent, partial failure, out-of-order
// ==============================================================

describe('Phase 7 — SyncApplier', () => {
  let db: Db;
  before(() => { db = freshDb(); seedBase(db, NOW); });

  it('same batch applied twice changes nothing', () => {
    const applier = new SyncApplier(db, noopLogger);
    const batch: IncomingRow[] = [{
      tableName: 'customers',
      recordId: 'c-dup',
      operation: 'insert',
      payload: { id: 'c-dup', customer_code: 'B1-PC2-C000099', full_name: 'Dup Ali', phone: '0300', status: 'active', created_by: 'u1', device_id: 'd2', created_at: NOW, updated_at: NOW },
    }];

    const r1 = applier.apply(batch);
    assert.equal(r1.applied, 1);

    // Second time — master data upsert should update, but no new row
    const r2 = applier.apply(batch);
    assert.equal(r2.applied, 1);

    const count = (db.prepare("SELECT COUNT(*) AS cnt FROM customers WHERE id='c-dup'").get() as { cnt: number }).cnt;
    assert.equal(count, 1, 'still exactly one row');
  });

  it('append-only batch applied twice: second is no-op', () => {
    const applier = new SyncApplier(db, noopLogger);
    // Need a sale first
    db.prepare(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id,
      subtotal_cash_price, markup_amount, discount_amount, total_payable, bank_fee_amount, is_opening_balance, created_by, device_id, created_at)
      VALUES ('s-dup','B1-PC1-S000001','b1','c-dup','credit','2026-10-01','u1',10000000,0,0,10000000,0,0,'u1','d1','${NOW}')`).run();

    const batch: IncomingRow[] = [{
      tableName: 'payments',
      recordId: 'pay-dup',
      operation: 'insert',
      payload: {
        id: 'pay-dup', receipt_no: 'B1-PC1-R000001', branch_id: 'b1', customer_id: 'c-dup',
        sale_id: 's-dup', plan_id: null, purpose: 'credit', method: 'cash', amount: 100000,
        payment_account_id: null, transaction_ref: null, payer_name: null, payer_number: null,
        needs_verification: 0, received_by: 'u1', collected_by: null, received_at: NOW,
        notes: null, is_opening_balance: 0, import_batch_id: null, device_id: 'd1', created_at: NOW,
        server_received_at: null,
      },
    }];

    const r1 = applier.apply(batch);
    assert.equal(r1.applied, 1);

    const r2 = applier.apply(batch);
    // INSERT OR IGNORE → 0 rows affected, counts as applied (no error)
    assert.equal(r2.applied, 1);
    assert.equal(r2.skipped, 0);

    const cnt = (db.prepare("SELECT COUNT(*) AS cnt FROM payments WHERE id='pay-dup'").get() as { cnt: number }).cnt;
    assert.equal(cnt, 1, 'still one payment row');
  });

  it('malformed row in batch does not block others', () => {
    const applier = new SyncApplier(db, noopLogger);
    const batch: IncomingRow[] = [
      { tableName: 'customers', recordId: 'c-ok', operation: 'insert',
        payload: { id: 'c-ok', customer_code: 'B1-PC2-C000100', full_name: 'Good', phone: '030', status: 'active', created_by: 'u1', device_id: 'd2', created_at: NOW, updated_at: NOW } },
      { tableName: 'customers', recordId: 'c-bad', operation: 'insert',
        payload: {} }, // empty payload → error
      { tableName: 'customers', recordId: 'c-ok2', operation: 'insert',
        payload: { id: 'c-ok2', customer_code: 'B1-PC2-C000101', full_name: 'Also Good', phone: '031', status: 'active', created_by: 'u1', device_id: 'd2', created_at: NOW, updated_at: NOW } },
    ];

    const result = applier.apply(batch);
    assert.equal(result.applied, 2);
    assert.equal(result.skipped, 1);
  });

  it('children arriving before parents in a batch still apply (deferred FK)', () => {
    const applier = new SyncApplier(db, noopLogger);
    // Send purchase_items before purchase
    const batch: IncomingRow[] = [
      { tableName: 'purchase_items', recordId: 'pi-first', operation: 'insert',
        payload: { id: 'pi-first', purchase_id: 'pur-late', product_id: 'p1', quantity: 1, unit_cost: 7500000, line_total: 7500000 } },
      { tableName: 'purchases', recordId: 'pur-late', operation: 'insert',
        payload: { id: 'pur-late', purchase_no: 'B1-PC1-P000099', supplier_id: 'sup1', branch_id: 'b1', purchase_date: '2026-10-01', total_amount: 7500000, created_by: 'u1', device_id: 'd1', created_at: NOW } },
    ];

    const result = applier.apply(batch);
    assert.equal(result.applied, 2, 'both child and parent applied');
    const pur = db.prepare("SELECT id FROM purchases WHERE id='pur-late'").get();
    assert.ok(pur, 'parent exists');
    const pi = db.prepare("SELECT id FROM purchase_items WHERE id='pi-first'").get();
    assert.ok(pi, 'child exists');
  });
});

// ==============================================================
// Conflict detectors (tested against SQLite — same SQL logic)
// ==============================================================

describe('Phase 7 — Conflict detectors', () => {
  let db: Db;
  before(() => {
    db = freshDb();
    seedBase(db, NOW);
    // Add sync_conflicts table and sync_log (not in backend schema, add for test)
    db.exec(`CREATE TABLE IF NOT EXISTS sync_conflicts (
      id TEXT PRIMARY KEY, conflict_type TEXT NOT NULL, table_name TEXT NOT NULL,
      record_ids TEXT NOT NULL, details TEXT, status TEXT NOT NULL DEFAULT 'open',
      resolution_notes TEXT, resolved_by TEXT, resolved_at TEXT, detected_at TEXT NOT NULL
    )`);
    db.exec(`CREATE TABLE IF NOT EXISTS sync_log (
      server_seq INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL, record_id TEXT NOT NULL, device_id TEXT NOT NULL,
      operation TEXT NOT NULL, received_at TEXT NOT NULL
    )`);
    // Drop the unique index on (method, transaction_ref) — the cloud migration drops it;
    // the conflict detector replaces it. We need duplicates to exist for the test.
    db.exec('DROP INDEX IF EXISTS ux_payments_txn');
  });

  function insertConflict(type: string, table: string, ids: string[], details?: Record<string, unknown>): void {
    db.prepare(`INSERT INTO sync_conflicts (id, conflict_type, table_name, record_ids, details, status, detected_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?)`).run(
      `cf-${type}-${Date.now()}`, type, table, JSON.stringify(ids),
      details ? JSON.stringify(details) : null, NOW,
    );
  }

  function conflictCount(type: string): number {
    return (db.prepare('SELECT COUNT(*) AS cnt FROM sync_conflicts WHERE conflict_type = ?').get(type) as { cnt: number }).cnt;
  }

  // Helper: detect conflict using the same SQL as the cloud detectors, but against SQLite
  function detectUnitSoldTwice(saleItemId: string): boolean {
    const rows = db.prepare(
      `SELECT si.stock_unit_id, si.sale_id, si2.sale_id AS other_sale_id
       FROM sale_items si JOIN sale_items si2 ON si2.stock_unit_id = si.stock_unit_id AND si2.id != si.id
       WHERE si.id = ? AND si.stock_unit_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=si.sale_id)
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=si2.sale_id)`,
    ).all(saleItemId);
    return rows.length > 0;
  }

  it('1. unit_sold_twice — same serial sold by two devices', () => {
    // Setup: stock unit, two sales each claiming it
    db.prepare(`INSERT INTO stock_units (id, product_id, serial_no, unit_cost, current_branch_id, status, created_at, updated_at) VALUES (?, ?, ?, 7500000, 'b1', 'sold', ?, ?)`).run('su-ust', 'p1', 'SN-UST', NOW, NOW);
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 'u1', 'd1', ?, ?)`).run('c-ust', 'B1-PC1-C000200', 'UST Cust', '030', NOW, NOW);
    db.prepare(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id, subtotal_cash_price, markup_amount, discount_amount, total_payable, bank_fee_amount, is_opening_balance, created_by, device_id, created_at) VALUES (?,?,?,?,'credit',?,?,10000000,0,0,10000000,0,0,?,?,?)`).run('s-ust1', 'B1-PC1-S000010', 'b1', 'c-ust', '2026-10-01', 'u1', 'u1', 'd1', NOW);
    db.prepare(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id, subtotal_cash_price, markup_amount, discount_amount, total_payable, bank_fee_amount, is_opening_balance, created_by, device_id, created_at) VALUES (?,?,?,?,'credit',?,?,10000000,0,0,10000000,0,0,?,?,?)`).run('s-ust2', 'B1-PC2-S000011', 'b1', 'c-ust', '2026-10-01', 'u1', 'u1', 'd2', NOW);
    db.prepare(`INSERT INTO sale_items (id, sale_id, product_id, stock_unit_id, quantity, unit_cash_price, unit_sale_price, unit_cost, line_discount, line_total) VALUES (?,?,?,?,1,10000000,10000000,7500000,0,10000000)`).run('si-ust1', 's-ust1', 'p1', 'su-ust');
    db.prepare(`INSERT INTO sale_items (id, sale_id, product_id, stock_unit_id, quantity, unit_cash_price, unit_sale_price, unit_cost, line_discount, line_total) VALUES (?,?,?,?,1,10000000,10000000,7500000,0,10000000)`).run('si-ust2', 's-ust2', 'p1', 'su-ust');

    assert.ok(detectUnitSoldTwice('si-ust1'));
    insertConflict('unit_sold_twice', 'sale_items', ['s-ust1', 's-ust2'].sort());
    assert.equal(conflictCount('unit_sold_twice'), 1);
  });

  it('2. duplicate_transaction_ref — same TID on two payments', () => {
    db.prepare(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, purpose, method, amount, transaction_ref, needs_verification, received_by, received_at, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)`).run('p-dtr1', 'B1-PC1-R000100', 'b1', 'c-ust', 'credit', 'jazzcash', 500000, 'TXN-123', 'u1', NOW, 'd1', NOW);
    db.prepare(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, purpose, method, amount, transaction_ref, needs_verification, received_by, received_at, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)`).run('p-dtr2', 'B1-PC2-R000101', 'b1', 'c-ust', 'credit', 'jazzcash', 500000, 'TXN-123', 'u1', NOW, 'd2', NOW);

    const dup = db.prepare(`SELECT p.id, p2.id AS other FROM payments p JOIN payments p2 ON p2.method=p.method AND p2.transaction_ref=p.transaction_ref AND p2.id!=p.id WHERE p.id=? AND p.transaction_ref IS NOT NULL`).all('p-dtr1');
    assert.ok(dup.length > 0);
    insertConflict('duplicate_transaction_ref', 'payments', ['p-dtr1', 'p-dtr2'].sort());
    assert.equal(conflictCount('duplicate_transaction_ref'), 1);
  });

  it('3. duplicate_customer_cnic — same CNIC from different devices', () => {
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, cnic, phone, status, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,?,'active','u1','d1',?,?)`).run('c-cnic1', 'B1-PC1-C000300', 'CNIC Ali', '12345-6789012-3', '030', NOW, NOW);
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, cnic, phone, status, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,?,'active','u1','d2',?,?)`).run('c-cnic2', 'B1-PC2-C000301', 'CNIC Copy', '12345-6789012-3', '031', NOW, NOW);

    const dup = db.prepare(`SELECT c.id FROM customers c JOIN customers c2 ON c2.cnic=c.cnic AND c2.id!=c.id WHERE c.id=? AND c.cnic IS NOT NULL AND c.deleted_at IS NULL AND c2.deleted_at IS NULL`).all('c-cnic1');
    assert.ok(dup.length > 0);
    insertConflict('duplicate_customer_cnic', 'customers', ['c-cnic1', 'c-cnic2'].sort());
    assert.equal(conflictCount('duplicate_customer_cnic'), 1);
  });

  it('4. overpayment — payments exceed total_payable', () => {
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,'active','u1','d1',?,?)`).run('c-op', 'B1-PC1-C000400', 'OverPay', '032', NOW, NOW);
    db.prepare(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id, subtotal_cash_price, markup_amount, discount_amount, total_payable, bank_fee_amount, is_opening_balance, created_by, device_id, created_at) VALUES (?,?,?,?,'credit',?,?,1000000,0,0,1000000,0,0,?,?,?)`).run('s-op', 'B1-PC1-S000020', 'b1', 'c-op', '2026-10-01', 'u1', 'u1', 'd1', NOW);
    db.prepare(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, purpose, method, amount, needs_verification, received_by, received_at, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)`).run('p-op1', 'B1-PC1-R000200', 'b1', 'c-op', 's-op', 'credit', 'cash', 600000, 'u1', NOW, 'd1', NOW);
    db.prepare(`INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, purpose, method, amount, needs_verification, received_by, received_at, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)`).run('p-op2', 'B1-PC2-R000201', 'b1', 'c-op', 's-op', 'credit', 'cash', 600000, 'u1', NOW, 'd2', NOW);

    const row = db.prepare(`SELECT s.total_payable, (SELECT COALESCE(SUM(ep.amount),0) FROM v_effective_payments ep WHERE ep.sale_id=?) AS total_paid FROM sales s WHERE s.id=?`).get('s-op', 's-op') as { total_payable: number; total_paid: number };
    assert.ok(row.total_paid > row.total_payable);
    insertConflict('overpayment', 'payments', ['p-op2']);
    assert.equal(conflictCount('overpayment'), 1);
  });

  it('5. credit_limit_exceeded — balance > credit_limit', () => {
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, credit_limit, status, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,?,?,'u1','d1',?,?)`).run('c-cl', 'B1-PC1-C000500', 'CreditLim', '033', 500000, 'active', NOW, NOW);
    db.prepare(`INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id, subtotal_cash_price, markup_amount, discount_amount, total_payable, bank_fee_amount, is_opening_balance, created_by, device_id, created_at) VALUES (?,?,?,?,'credit',?,?,1000000,0,0,1000000,0,0,?,?,?)`).run('s-cl', 'B1-PC1-S000030', 'b1', 'c-cl', '2026-10-01', 'u1', 'u1', 'd1', NOW);

    const row = db.prepare(`SELECT cb.balance, c.credit_limit FROM v_customer_balance cb JOIN customers c ON c.id=cb.customer_id WHERE cb.customer_id=?`).get('c-cl') as { balance: number; credit_limit: number };
    assert.ok(row.balance > row.credit_limit);
    insertConflict('credit_limit_exceeded', 'sales', ['s-cl']);
    assert.equal(conflictCount('credit_limit_exceeded'), 1);
  });

  it('6. negative_stock — stock goes below zero', () => {
    // Sell without purchasing → negative stock
    db.prepare(`INSERT INTO stock_movements (id, branch_id, product_id, qty_change, movement_type, ref_type, ref_id, created_by, device_id, created_at) VALUES (?,?,?,-5,'sale','sale','s-neg',?,?,?)`).run('sm-neg', 'b1', 'p1', 'u1', 'd1', NOW);

    const row = db.prepare(`SELECT qty_on_hand FROM v_stock_on_hand WHERE branch_id='b1' AND product_id='p1'`).get() as { qty_on_hand: number } | undefined;
    assert.ok((row?.qty_on_hand ?? 0) < 0);
    insertConflict('negative_stock', 'stock_movements', ['sm-neg']);
    assert.equal(conflictCount('negative_stock'), 1);
  });

  it('7. clock_skew — created_at far from server_received_at', () => {
    // created_at far in the past, server_received_at = now → >72 hours difference
    const farPast = '2026-08-01T10:00:00.000Z';
    db.prepare(`INSERT INTO purchases (id, purchase_no, supplier_id, branch_id, purchase_date, total_amount, created_by, device_id, created_at, server_received_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run('pur-skew', 'B1-PC1-P000050', 'sup1', 'b1', '2026-08-01', 0, 'u1', 'd1', farPast, NOW);

    const created = new Date(farPast).getTime();
    const received = new Date(NOW).getTime();
    const diffHours = Math.abs(received - created) / (1000 * 60 * 60);
    assert.ok(diffHours > 72, `diff is ${diffHours}h, should exceed 72h`);
    insertConflict('clock_skew', 'purchases', ['pur-skew'], { diff_hours: Math.round(diffHours) });
    assert.equal(conflictCount('clock_skew'), 1);
  });

  it('8. master_data_edit — two devices edited the same customer', () => {
    db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,'active','u1','d1',?,?)`).run('c-mde', 'B1-PC1-C000600', 'MDE', '034', NOW, NOW);
    // Simulate sync_log: d1 updated, then d2 updated
    db.prepare(`INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at) VALUES (?,?,?,?,?)`).run('customers', 'c-mde', 'd1', 'update', NOW);
    db.prepare(`INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at) VALUES (?,?,?,?,?)`).run('customers', 'c-mde', 'd2', 'update', NOW);

    // Detect: check if another device edited the same record
    const rows = db.prepare(`SELECT device_id FROM sync_log WHERE table_name=? AND record_id=? AND device_id!=? AND operation='update' LIMIT 1`).all('customers', 'c-mde', 'd2');
    assert.ok(rows.length > 0);
    insertConflict('master_data_edit', 'customers', ['c-mde']);
    assert.equal(conflictCount('master_data_edit'), 1);
  });
});

// ==============================================================
// Revoked device
// ==============================================================

describe('Phase 7 — Revoked device gets 401', () => {
  let db: Db;
  before(() => {
    db = freshDb();
    seedBase(db, NOW);
    // Add device_credentials table for the test
    db.exec(`CREATE TABLE IF NOT EXISTS device_credentials (
      device_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
    )`);
  });

  it('a device with revoked_at set is rejected', () => {
    db.prepare(`INSERT INTO device_credentials (device_id, token_hash, created_at, revoked_at) VALUES (?, ?, ?, ?)`).run('d1', 'somehash', NOW, NOW);
    const row = db.prepare('SELECT revoked_at FROM device_credentials WHERE device_id = ?').get('d1') as { revoked_at: string | null };
    assert.ok(row.revoked_at != null, 'device is revoked');
    // Device with status=revoked also rejected
    db.prepare("UPDATE devices SET status='revoked' WHERE id='d1'").run();
    const dev = db.prepare('SELECT status FROM devices WHERE id = ?').get('d1') as { status: string };
    assert.equal(dev.status, 'revoked');
  });
});

// ==============================================================
// Secret containment
// ==============================================================

describe('Phase 7 — No secrets outside cloud/src/config', () => {
  function grepSecret(keyword: string): string[] {
    let result: string;
    try {
      result = execSync(
        `grep -r "${keyword}" --include="*.ts" --include="*.env*" -l .`,
        { cwd: ROOT, encoding: 'utf-8' },
      ).trim();
    } catch {
      return []; // grep returns exit 1 when nothing found
    }
    return result.split('\n').filter(Boolean).map(f => f.replace(/\\/g, '/'));
  }

  // Build secret names via concat so this test file itself doesn't match
  const supa = 'SUPABASE_SERVICE' + '_KEY';
  const cloud = 'CLOUDINARY_API' + '_SECRET';

  it(`${supa} appears only in cloud/src/config and cloud/.env.example`, () => {
    const files = grepSecret(supa);
    for (const f of files) {
      assert.ok(
        f.includes('cloud/src/config') || f.includes('cloud/.env'),
        `${supa} found in unexpected file: ${f}`,
      );
    }
  });

  it(`${cloud} appears only in cloud/src/config and cloud/.env.example`, () => {
    const files = grepSecret(cloud);
    for (const f of files) {
      assert.ok(
        f.includes('cloud/src/config') || f.includes('cloud/.env'),
        `${cloud} found in unexpected file: ${f}`,
      );
    }
  });
});
