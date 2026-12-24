import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PushService, type BatchRow } from '../src/services/push.service.js';
import { PullService } from '../src/services/pull.service.js';
import { SyncController } from '../src/controllers/sync.controller.js';
import { RowRejected, type SyncRepository, type SyncLogRow } from '../src/repositories/sync.repository.js';
import type { PgPool } from '../src/db/pool.js';
import type { ConflictService } from '../src/services/conflict.service.js';

const logger = { debug() {}, info() {}, warn() {}, error() {} };

function fakePool(opts: { failOn?: string } = {}) {
  const calls: string[] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      calls.push(sql.trim().split('\n')[0]!.slice(0, 80));
      if (opts.failOn && sql.startsWith(opts.failOn)) throw new Error('connection lost');
      void params;
      return { rows: [], rowCount: 0 };
    },
    release() { calls.push('release'); },
  };
  return { pool: { connect: async () => client } as unknown as PgPool, calls };
}

const noConflicts = { runAll: async () => [] } as unknown as ConflictService;
const row = (seq: number, tableName: string, id = `r${seq}`): BatchRow => ({ seq, tableName, recordId: id, operation: 'insert', payload: { id } });

function repoThat(apply: (table: string, id: string) => Promise<'ok' | 'duplicate'>): SyncRepository {
  return { applyRow: async (_c: unknown, table: string, payload: { id: string }) => apply(table, payload.id) } as unknown as SyncRepository;
}

describe('PushService', () => {
  it('writes parents before children, in one transaction, and answers every row by its seq', async () => {
    const { pool, calls } = fakePool();
    const order: string[] = [];
    const svc = new PushService(pool, repoThat(async t => { order.push(t); return 'ok'; }), noConflicts, logger);
    const out = await svc.applyBatch([row(1, 'payments'), row(2, 'sale_items'), row(3, 'sales'), row(4, 'customers')], 'dev1');
    assert.deepEqual(order, ['customers', 'sales', 'sale_items', 'payments']);
    assert.deepEqual(out.results.map(r => [r.seq, r.status]), [[1, 'ok'], [2, 'ok'], [3, 'ok'], [4, 'ok']]);
    assert.equal(calls[0], 'BEGIN');
    assert.ok(calls.includes("SELECT set_config('app.device_id', $1, true)"));
    assert.equal(calls.filter(c => c === 'COMMIT').length, 1);
    assert.equal(calls.at(-1), 'release');
  });

  it('one bad row is answered on its own and does not undo or hide the others', async () => {
    const { pool, calls } = fakePool();
    const svc = new PushService(pool, repoThat(async (_t, id) => {
      if (id === 'bad') throw Object.assign(new Error('duplicate key sale_no'), { code: '23505' });
      return 'ok';
    }), noConflicts, logger);
    const out = await svc.applyBatch([row(1, 'customers', 'a'), row(2, 'customers', 'bad'), row(3, 'customers', 'c')], 'dev1');
    assert.deepEqual(out.results.map(r => r.status), ['ok', 'rejected', 'ok']);
    assert.equal(calls.filter(c => c.startsWith('ROLLBACK TO SAVEPOINT')).length, 1);
    assert.equal(out.applied, 2);
  });

  it('classifies errors: missing parent and busy database retry; bad data and unique clashes are refused', async () => {
    const status = async (err: unknown) => {
      const { pool } = fakePool();
      const svc = new PushService(pool, repoThat(async () => { throw err; }), noConflicts, logger);
      return (await svc.applyBatch([row(1, 'customers')], 'd')).results[0]!.status;
    };
    assert.equal(await status(Object.assign(new Error('fk'), { code: '23503' })), 'retry');
    assert.equal(await status(Object.assign(new Error('deadlock'), { code: '40P01' })), 'retry');
    assert.equal(await status(Object.assign(new Error('uniq'), { code: '23505' })), 'rejected');
    assert.equal(await status(Object.assign(new Error('bad text'), { code: '22P02' })), 'rejected');
    assert.equal(await status(Object.assign(new Error('no column'), { code: '42703' })), 'rejected');
    assert.equal(await status(new RowRejected('Unknown table')), 'rejected');
    assert.equal(await status(new Error('ECONNRESET')), 'retry', 'unknown trouble is retried, never dropped');
  });

  it('a table that is not synced is refused without touching the database row path', async () => {
    const { pool } = fakePool();
    let touched = false;
    const svc = new PushService(pool, repoThat(async () => { touched = true; return 'ok'; }), noConflicts, logger);
    const out = await svc.applyBatch([row(1, 'sync_log')], 'd');
    assert.equal(out.results[0]!.status, 'rejected');
    assert.equal(touched, false);
  });

  it('if the whole transaction fails to commit, every row is told to retry (nothing is lost)', async () => {
    const { pool } = fakePool({ failOn: 'COMMIT' });
    const svc = new PushService(pool, repoThat(async () => 'ok'), noConflicts, logger);
    const out = await svc.applyBatch([row(1, 'customers'), row(2, 'categories')], 'd');
    assert.deepEqual(out.results.map(r => r.status), ['retry', 'retry']);
    assert.equal(out.applied, 0);
  });

  it('a repeated row is reported as a duplicate, and a failing conflict check never changes the answer', async () => {
    const { pool } = fakePool();
    const exploding = { runAll: async () => { throw new Error('detector bug'); } } as unknown as ConflictService;
    const svc = new PushService(pool, repoThat(async (_t, id) => (id === 'seen' ? 'duplicate' : 'ok')), exploding, logger);
    const out = await svc.applyBatch([row(1, 'customers', 'seen'), row(2, 'customers', 'new')], 'd');
    assert.deepEqual(out.results.map(r => r.status), ['duplicate', 'ok']);
  });
});

describe('PullService', () => {
  const log = (seq: number, table: string, id: string): SyncLogRow => ({ server_seq: String(seq), table_name: table, record_id: id, device_id: 'web', operation: 'update', received_at: 'x' });
  const repo = (logRows: SyncLogRow[], data: Record<string, Record<string, unknown>>) =>
    ({ getChangesSince: async () => ({ log: logRows, data: new Map(Object.entries(data)) }) }) as unknown as SyncRepository;

  it('sends a record changed several times once, in its latest state, and moves the cursor past all of it', async () => {
    const svc = new PullService(repo([log(5, 'products', 'p1'), log(6, 'customers', 'c1'), log(7, 'products', 'p1')], { 'products:p1': { id: 'p1' }, 'customers:c1': { id: 'c1' } }));
    const out = await svc.pull('4', 'dev', 100);
    assert.deepEqual(out.rows.map(r => [r.recordId, r.serverSeq]), [['c1', 6], ['p1', 7]]);
    assert.equal(out.nextCursor, '7');
    assert.equal(out.hasMore, false);
  });

  it('skips a change whose record no longer exists but still advances, and reports a full page as hasMore', async () => {
    const svc = new PullService(repo([log(1, 'products', 'gone'), log(2, 'products', 'p2')], { 'products:p2': { id: 'p2' } }));
    const out = await svc.pull('0', 'dev', 2);
    assert.deepEqual(out.rows.map(r => r.recordId), ['p2']);
    assert.equal(out.nextCursor, '2');
    assert.equal(out.hasMore, true);
  });

  it('with nothing new the cursor stays where it was', async () => {
    const out = await new PullService(repo([], {})).pull('42', 'dev', 100);
    assert.deepEqual([out.rows.length, out.nextCursor, out.hasMore], [0, '42', false]);
  });
});

describe('SyncController input checks', () => {
  const ctrl = new SyncController({ applyBatch: async () => ({ results: [], applied: 0, conflicts: 0 }) } as unknown as PushService, { pull: async () => ({}) } as unknown as PullService);
  const res = { status() { return this; }, json() { return this; } };
  const push = (body: unknown) => ctrl.push({ body, deviceId: 'd' } as never, res as never);
  const pull = (q: Record<string, unknown>) => ctrl.pull({ query: q, deviceId: 'd' } as never, res as never);

  it('refuses malformed pushes with 400 instead of crashing or half-applying', async () => {
    await assert.rejects(push(undefined), { statusCode: 400 });
    await assert.rejects(push({ batch: [] }), { statusCode: 400 });
    await assert.rejects(push({ batch: [{ seq: 1, tableName: 'sales', recordId: 'a', payload: { id: 'different' } }] }), { statusCode: 400 });
    await assert.rejects(push({ batch: [{ seq: 1, tableName: 'sales', recordId: 'a', payload: { id: 'a' } }, { seq: 1, tableName: 'sales', recordId: 'b', payload: { id: 'b' } }] }), { statusCode: 400 });
    await assert.rejects(push({ batch: Array.from({ length: 501 }, (_, i) => ({ seq: i, tableName: 'sales', recordId: String(i), payload: { id: String(i) } })) }), { statusCode: 400 });
    await assert.doesNotReject(push({ batch: [{ seq: 1, tableName: 'sales', recordId: 'a', payload: { id: 'a' } }] }));
  });

  it('refuses a non-numeric cursor', async () => {
    await assert.rejects(pull({ cursor: "1; DROP TABLE x" }), { statusCode: 400 });
    await assert.doesNotReject(pull({ cursor: '12', limit: '9999' }));
  });
});

import { UpstashInvalidator } from '../src/cache/webCache.js';

describe('web cache invalidation after a sync batch', () => {
  it('bumps the branch version in Redis once rows were stored, and never when nothing changed', async () => {
    const sent: string[] = [];
    const inv = new UpstashInvalidator('https://x.upstash.io/', 'tok', async () => 'branch-1', (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response('[]'); }) as unknown as typeof fetch);
    const { pool } = fakePool();
    const stored = new PushService(pool, repoThat(async () => 'ok'), noConflicts, logger, inv);
    await stored.applyBatch([row(1, 'customers')], 'd');
    assert.deepEqual(sent, ['[["INCR","ver:branch-1"]]']);
    const same = new PushService(pool, repoThat(async () => 'duplicate'), noConflicts, logger, inv);
    await same.applyBatch([row(2, 'customers')], 'd');
    assert.equal(sent.length, 1, 'a replay that changed nothing does not clear the cache');
  });

  it('a Redis outage or a missing branch never fails or delays the sync answer', async () => {
    const down = new UpstashInvalidator('https://x.upstash.io', 't', async () => 'b', (async () => { throw new Error('offline'); }) as typeof fetch);
    await assert.doesNotReject(down.bumpBranch());
    const noBranch = new UpstashInvalidator('https://x.upstash.io', 't', async () => undefined, (async () => { throw new Error('must not be called'); }) as typeof fetch);
    await assert.doesNotReject(noBranch.bumpBranch());
    const failingLookup = new UpstashInvalidator('https://x.upstash.io', 't', async () => { throw new Error('db down'); });
    await assert.doesNotReject(failingLookup.bumpBranch());
  });
});

import { runtimeDatabaseUrl } from '../src/db/poolUrl.js';
describe('runtimeDatabaseUrl (cloud)', () => {
  const session = 'postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
  it('uses the transaction pooler for a Supabase pooler address, honours an explicit pool address, leaves others alone', () => {
    assert.match(runtimeDatabaseUrl(session, undefined), /:6543\/postgres$/);
    assert.equal(runtimeDatabaseUrl(session, 'postgresql://x@h:6543/db'), 'postgresql://x@h:6543/db');
    assert.equal(runtimeDatabaseUrl('postgres://u:p@localhost:5432/d', undefined), 'postgres://u:p@localhost:5432/d');
    assert.equal(runtimeDatabaseUrl('garbage', undefined), 'garbage');
  });
});
