import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/migrate.js';
import { installSyncTriggers } from '../src/sync/triggers.js';
import { SyncPusher, backoffMs } from '../src/sync/pusher.js';
import { SyncPuller } from '../src/sync/puller.js';
import { SyncApplier, type IncomingRow } from '../src/sync/applier.js';
import type { Db } from '../src/db/connection.js';

const MIG = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const NOW = '2026-12-24T10:00:00.000Z';
const log = { debug() {}, info() {}, warn() {}, error() {} };

function fresh(): Db {
  const db = new Database(':memory:') as Db;
  db.pragma('foreign_keys = ON');
  runMigrations(db, MIG, () => NOW);
  installSyncTriggers(db);
  db.prepare(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('b1','B1','Main',1,?,?)`).run(NOW, NOW);
  db.prepare(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('d1','b1','PC1','PC','active',72,?,?)`).run(NOW, NOW);
  db.prepare(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r1','Owner','[]',1,?,?)`).run(NOW, NOW);
  db.prepare(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES ('u1','Owner','o','x','r1',1,1,?,?)`).run(NOW, NOW);
  db.exec('DELETE FROM sync_outbox'); // setup rows are not part of what these tests are about
  return db;
}
const count = (db: Db, sql: string): number => (db.prepare(sql).get() as { c: number }).c;
const customer = (id: string, name = 'Ali', updated = NOW) => ({ id, customer_code: `C-${id}`, full_name: name, phone: '0300', status: 'active', created_by: 'u1', device_id: 'd1', created_at: NOW, updated_at: updated });
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe('outbox triggers', () => {
  it('queue every insert and update of a synced table, in the same transaction as the write', () => {
    const db = fresh();
    db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c1','Fridges',?,?)`).run(NOW, NOW);
    db.prepare(`UPDATE categories SET name = 'ACs' WHERE id = 'c1'`).run();
    const rows = db.prepare(`SELECT operation, payload FROM sync_outbox ORDER BY seq`).all() as Array<{ operation: string; payload: string }>;
    assert.deepEqual(rows.map(r => r.operation), ['insert', 'update']);
    assert.equal((JSON.parse(rows[1]!.payload) as { name: string }).name, 'ACs');
  });

  it('a rolled-back write leaves nothing queued (all or nothing)', () => {
    const db = fresh();
    assert.throws(() => db.transaction(() => {
      db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c2','X',?,?)`).run(NOW, NOW);
      throw new Error('boom');
    })());
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_outbox'), 0);
  });

  it('append-only tables are queued on insert only and local-only tables never', () => {
    const db = fresh();
    db.prepare(`INSERT INTO audit_log (id, table_name, record_id, action, created_at) VALUES ('a1','x','y','insert',?)`).run(NOW);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM sqlite_master WHERE type='trigger' AND name = 'sync_out_audit_log_upd'`), 0);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM sync_outbox WHERE table_name = 'audit_log'`), 1);
    db.exec(`INSERT INTO sync_state (device_id) VALUES ('d1')`);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM sync_outbox WHERE table_name = 'sync_state'`), 0);
  });

  it('rows written by the puller are not echoed back to the cloud', () => {
    const db = fresh();
    new SyncApplier(db, log).apply([{ tableName: 'customers', recordId: 'c9', operation: 'insert', payload: customer('c9') }]);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM customers WHERE id = 'c9'`), 1);
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_outbox'), 0);
    db.prepare(`UPDATE customers SET phone = '0311' WHERE id = 'c9'`).run();
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_outbox'), 1, 'a normal local edit is queued again');
  });

  it('installing twice is harmless and covers every synced table that exists locally', () => {
    const db = fresh();
    const n = installSyncTriggers(db);
    assert.ok(n >= 30);
    assert.equal(installSyncTriggers(db), n);
  });
});

describe('SyncPusher', () => {
  let db: Db;
  beforeEach(() => {
    db = fresh();
    for (const id of ['c1', 'c2', 'c3']) db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, created_by, device_id, created_at, updated_at) VALUES (?,?,?,?,'u1','d1',?,?)`).run(id, `C-${id}`, id, '0', NOW, NOW);
  });
  const seqs = (d: Db): number[] => (d.prepare('SELECT seq FROM sync_outbox ORDER BY seq').all() as Array<{ seq: number }>).map(r => r.seq);
  const push = (d: Db, f: typeof fetch) => new SyncPusher(d, 'https://cloud', 'tok', log, f, () => Date.parse(NOW)).push();

  it('deletes only rows the cloud confirmed (stored or duplicate); the rest stay', async () => {
    const [a, b, c] = seqs(db);
    const out = await push(db, reply({ data: { results: [{ seq: a, status: 'ok' }, { seq: b, status: 'duplicate' }, { seq: c, status: 'retry', error: 'parent missing' }] } }) as typeof fetch);
    assert.deepEqual([out.pushed, out.retried, out.dead], [2, 1, 0]);
    assert.deepEqual(seqs(db), [c]);
    const row = db.prepare('SELECT attempts, last_error, next_attempt_at FROM sync_outbox').get() as { attempts: number; last_error: string; next_attempt_at: string };
    assert.equal(row.attempts, 1);
    assert.equal(row.last_error, 'parent missing');
    assert.ok(row.next_attempt_at > NOW, 'backs off before the next try');
  });

  it('a dropped connection keeps everything queued (the cloud may or may not have stored it; a retry is safe)', async () => {
    const out = await push(db, (async () => { throw new Error('socket hang up'); }) as typeof fetch);
    assert.equal(out.unreachable, true);
    assert.equal(seqs(db).length, 3);
  });

  it('a record the cloud refuses for good is parked as dead and does not block the queue', async () => {
    const [a, b, c] = seqs(db);
    await push(db, reply({ data: { results: [{ seq: a, status: 'rejected', error: 'bad column' }, { seq: b, status: 'ok' }, { seq: c, status: 'ok' }] } }) as typeof fetch);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM sync_outbox WHERE status = 'dead'`), 1);
    const again = await push(db, reply({ data: { results: [] } }) as typeof fetch);
    assert.equal(again.pushed, 0); // nothing ready: the dead row is not retried
  });

  it('a reply that names fewer rows than were sent does not delete the unanswered ones', async () => {
    const [a] = seqs(db);
    await push(db, reply({ data: { results: [{ seq: a, status: 'ok' }] } }) as typeof fetch);
    assert.equal(seqs(db).length, 2);
  });

  it('401 stops syncing without touching the queue; 5xx and garbage replies back off', async () => {
    assert.equal((await push(db, reply({}, 401) as typeof fetch)).deviceRejected, true);
    assert.equal(seqs(db).length, 3);
    assert.equal((await push(db, reply({}, 503) as typeof fetch)).unreachable, true);
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_outbox WHERE attempts = 1'), 3);
  });

  it('413 retries the same rows in smaller pieces', async () => {
    let calls = 0;
    const sizes: number[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls += 1;
      const n = (JSON.parse(String(init.body)) as { batch: unknown[] }).batch.length;
      sizes.push(n);
      if (n > 1) return new Response('{}', { status: 413 });
      const seq = (JSON.parse(String(init.body)) as { batch: Array<{ seq: number }> }).batch[0]!.seq;
      return new Response(JSON.stringify({ data: { results: [{ seq, status: 'ok' }] } }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await push(db, f);
    assert.equal(out.pushed, 3);
    assert.ok(sizes[0]! > 1 && sizes.includes(1));
    assert.ok(calls >= 4);
  });


  it('backoff grows, is capped at one hour, and jitter stays within 10%', () => {
    assert.equal(backoffMs(0, () => 0), 30_000);
    assert.equal(backoffMs(1, () => 0), 60_000);
    assert.equal(backoffMs(30, () => 0), 3_600_000);
    assert.equal(backoffMs(2, () => 1), 132_000);
  });
});

describe('SyncPuller + SyncApplier', () => {
  it('reads the cloud envelope, follows pages, and does NOT save the cursor itself', async () => {
    const db = fresh();
    const pages = [
      { rows: [{ tableName: 'customers', recordId: 'c1', operation: 'insert', payload: customer('c1'), serverSeq: 1 }], nextCursor: '1', hasMore: true },
      { rows: [{ tableName: 'customers', recordId: 'c2', operation: 'insert', payload: customer('c2'), serverSeq: 2 }], nextCursor: '2', hasMore: false },
    ];
    let i = 0;
    const urls: string[] = [];
    const puller = new SyncPuller(db, 'https://cloud', 't', 'd1', log, (async (u: string) => { urls.push(u); return new Response(JSON.stringify({ data: pages[i++] }), { status: 200 }); }) as unknown as typeof fetch);
    const out = await puller.pull();
    assert.equal(out.rows.length, 2);
    assert.equal(out.nextCursor, '2');
    assert.ok(urls[1]!.includes('cursor=1'));
    assert.equal(puller.currentCursor(), '0', 'cursor only moves when the rows are applied');
  });

  it('an unexpected reply shape is treated as unreachable, not as "no changes"', async () => {
    const db = fresh();
    const puller = new SyncPuller(db, 'https://cloud', 't', 'd1', log, reply({ rows: [] }) as typeof fetch);
    const out = await puller.pull();
    assert.equal(out.unreachable, true);
  });

  it('applies rows and moves the cursor in one transaction', () => {
    const db = fresh();
    const applier = new SyncApplier(db, log);
    applier.apply([{ tableName: 'customers', recordId: 'c1', operation: 'insert', payload: customer('c1') }], { deviceId: 'd1', value: '42' });
    assert.equal((db.prepare('SELECT last_pull_cursor AS v FROM sync_state WHERE device_id = ?').get('d1') as { v: string }).v, '42');
  });

  it('a row whose parent has not arrived is parked, kept, and applied once the parent shows up', () => {
    const db = fresh();
    const applier = new SyncApplier(db, log);
    const item: IncomingRow = { tableName: 'purchase_items', recordId: 'pi1', operation: 'insert', payload: { id: 'pi1', purchase_id: 'p-missing', product_id: 'nope', quantity: 1, unit_cost: 1, line_total: 1 } };
    const first = applier.apply([item]);
    assert.deepEqual([first.applied, first.parked], [0, 1]);
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_parked'), 1);
    assert.equal(applier.retryParked().parked, 1, 'still missing, still parked');

    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('cat','C','${NOW}','${NOW}')`);
    db.exec(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, created_at, updated_at) VALUES ('nope','cat','M','P',1,1,'${NOW}','${NOW}')`);
    db.exec(`INSERT INTO suppliers (id, name, created_at, updated_at) VALUES ('s1','S','${NOW}','${NOW}')`);
    db.exec(`INSERT INTO purchases (id, purchase_no, supplier_id, branch_id, purchase_date, total_amount, created_by, device_id, created_at) VALUES ('p-missing','P1','s1','b1','2026-12-24',1,'u1','d1','${NOW}')`);
    db.exec('PRAGMA foreign_keys = ON');
    const retried = applier.retryParked();
    assert.deepEqual([retried.applied, retried.parked], [1, 0]);
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM sync_parked'), 0);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM purchase_items WHERE id = 'pi1'`), 1);
  });

  it('the newer edit wins on both sides: an older copy never overwrites a newer one', () => {
    const db = fresh();
    const applier = new SyncApplier(db, log);
    applier.apply([{ tableName: 'customers', recordId: 'c1', operation: 'insert', payload: customer('c1', 'Newer', '2026-12-24T12:00:00.000Z') }]);
    applier.apply([{ tableName: 'customers', recordId: 'c1', operation: 'update', payload: customer('c1', 'Older', '2026-12-24T09:00:00.000Z') }]);
    assert.equal((db.prepare(`SELECT full_name AS n FROM customers WHERE id = 'c1'`).get() as { n: string }).n, 'Newer');
    applier.apply([{ tableName: 'customers', recordId: 'c1', operation: 'update', payload: customer('c1', 'Newest', '2026-12-24T13:00:00.000Z') }]);
    assert.equal((db.prepare(`SELECT full_name AS n FROM customers WHERE id = 'c1'`).get() as { n: string }).n, 'Newest');
  });

  it('copes with a newer cloud schema and Postgres types: unknown columns dropped, booleans and objects converted', () => {
    const db = fresh();
    new SyncApplier(db, log).apply([{ tableName: 'customers', recordId: 'c5', operation: 'insert', payload: { ...customer('c5'), brand_new_column: 'x', notes: { a: 1 } } }]);
    const row = db.prepare(`SELECT notes FROM customers WHERE id = 'c5'`).get() as { notes: string };
    assert.equal(row.notes, '{"a":1}');
    new SyncApplier(db, log).apply([{ tableName: 'categories', recordId: 'k', operation: 'insert', payload: { id: 'k', name: 'K', created_at: NOW, updated_at: NOW, deleted_at: null } }]);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM categories WHERE id = 'k'`), 1);
  });

  it('an append-only row replayed any number of times is stored once', () => {
    const db = fresh();
    const row: IncomingRow = { tableName: 'audit_log', recordId: 'a1', operation: 'insert', payload: { id: 'a1', table_name: 't', record_id: 'r', action: 'insert', created_at: NOW } };
    const applier = new SyncApplier(db, log);
    applier.apply([row]); applier.apply([row]); applier.apply([row]);
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM audit_log WHERE id = 'a1'`), 1);
  });
});

import { SyncScheduler } from '../src/sync/scheduler.js';
import type { AttachmentUploader } from '../src/sync/attachmentUploader.js';
import { SyncRepository } from '../src/repositories/sync.repository.js';

describe('SyncScheduler', () => {
  function build(over: { push?: () => Promise<unknown>; pull?: () => Promise<unknown> }) {
    const db = fresh();
    let pushes = 0;
    const pusher = { push: async () => { pushes += 1; return await (over.push ?? (async () => ({ pushed: 0, retried: 0, dead: 0, deviceRejected: false, unreachable: false })))(); } };
    const puller = { pull: over.pull ?? (async () => ({ rows: [], nextCursor: '0', deviceRejected: false, unreachable: false })), currentCursor: () => '0' };
    const uploader = { uploadPending: async () => 0 } as unknown as AttachmentUploader;
    const sched = new SyncScheduler(pusher as never, puller as never, new SyncApplier(db, log), uploader, log, 'd1');
    return { sched, db, pushes: () => pushes };
  }

  it('a second Force Sync while one is running does nothing (no double send)', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const { sched, pushes } = build({ push: async () => { await gate; return { pushed: 0, retried: 0, dead: 0, deviceRejected: false, unreachable: false }; } });
    const first = sched.cycle();
    await sched.cycle(); // returns immediately
    release();
    await first;
    assert.equal(pushes(), 1);
  });

  it('a rejected device token stops all further cycles and says why', async () => {
    const { sched, pushes } = build({ push: async () => ({ pushed: 0, retried: 0, dead: 0, deviceRejected: true, unreachable: false }) });
    await sched.cycle();
    await sched.cycle();
    assert.equal(pushes(), 1);
    assert.equal(sched.state.deviceRejected, true);
    assert.match(sched.state.lastError ?? '', /rejected/);
  });

  it('an unreachable cloud is reported without losing anything, and recovers on the next good cycle', async () => {
    let down = true;
    const { sched } = build({ pull: async () => ({ rows: [], nextCursor: '0', deviceRejected: false, unreachable: down }) });
    await sched.cycle();
    assert.match(sched.state.lastError ?? '', /could not be reached/);
    down = false;
    await sched.cycle();
    assert.equal(sched.state.lastError, null);
    assert.ok(sched.state.lastOkAt);
  });

  it('status counts waiting, failing, refused and parked records separately', () => {
    const db = fresh();
    db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c1','A',?,?),('c2','B',?,?),('c3','C',?,?)`).run(NOW, NOW, NOW, NOW, NOW, NOW);
    db.exec(`UPDATE sync_outbox SET attempts = 2 WHERE record_id = 'c2'; UPDATE sync_outbox SET status = 'dead' WHERE record_id = 'c3'`);
    db.prepare(`INSERT INTO sync_parked (table_name, record_id, operation, payload, parked_at) VALUES ('sales','s','insert','{}',?)`).run(NOW);
    const repo = new SyncRepository(db);
    assert.deepEqual([repo.outboxCount(), repo.failingOutboxCount(), repo.deadOutboxCount(), repo.parkedCount()], [2, 1, 1, 1]);
  });
});
