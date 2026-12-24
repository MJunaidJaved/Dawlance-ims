import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import http from 'node:http';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { SqliteDriver } from '../src/db/sqliteDriver.js';
import { ReadCache } from '../src/cache/readCache.js';
import { UpstashClient, type CacheClient } from '../src/cache/upstash.client.js';
import { createReadCache } from '../src/cache/factory.js';
import { cachedGet, invalidateOnWrite } from '../src/middlewares/cacheRoute.js';
import { LoginThrottle, MAX_FAILED_LOGINS, LOGIN_WINDOW_MINUTES } from '../src/auth/loginThrottle.js';
import { LoginAttemptRepository } from '../src/repositories/loginAttempt.repository.js';
import { FixedClock } from '../src/utils/dates.js';
import { loadConfig } from '../src/config/index.js';

/** In-memory stand-in that speaks the same pipeline contract as Upstash. */
class FakeRedis implements CacheClient {
  store = new Map<string, string>();
  calls = 0;
  down = false;
  async pipeline(cmds: ReadonlyArray<ReadonlyArray<string | number>>): Promise<Array<unknown> | null> {
    this.calls += 1;
    if (this.down) return null;
    return cmds.map(c => {
      const [op, key, val] = c as [string, string, string];
      if (op === 'GET') return this.store.get(key) ?? null;
      if (op === 'SET') { this.store.set(key, val); return 'OK'; }
      if (op === 'INCR') { const n = Number(this.store.get(key) ?? 0) + 1; this.store.set(key, String(n)); return n; }
      return null;
    });
  }
}

async function serve(app: express.Express): Promise<{ base: string; close: () => Promise<void> }> {
  const server: http.Server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise<void>(r => server.close(() => r())) };
}

function appWith(cache: ReadCache, counter: { n: number; value: number }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.actor = { userId: 'u', deviceId: 'd', branchId: 'b1', roleId: 'r', permissions: [], isOwner: true }; next(); });
  app.use(invalidateOnWrite(cache));
  app.get('/report', cachedGet(cache, 30), (_req, res) => { counter.n += 1; res.json({ data: counter.value }); });
  app.get('/broken', cachedGet(cache, 30), (_req, res) => { counter.n += 1; res.status(500).json({ error: 'x' }); });
  app.post('/write', (_req, res) => { counter.value += 1; res.status(201).json({ data: 'ok' }); });
  app.post('/bad-write', (_req, res) => { res.status(400).json({ error: 'no' }); });
  return app;
}

describe('ReadCache + middleware', () => {
  it('serves repeat reads from cache and a write invalidates before the client sees success', async () => {
    const redis = new FakeRedis();
    const counter = { n: 0, value: 10 };
    const { base, close } = await serve(appWith(new ReadCache(redis), counter));
    const get = async () => (await (await fetch(`${base}/report?from=a`)).json() as { data: number }).data;

    assert.equal(await get(), 10);
    assert.equal(await get(), 10);
    assert.equal(counter.n, 1, 'second read must come from the cache');

    await fetch(`${base}/write`, { method: 'POST' });
    assert.equal(await get(), 11, 'first read after a write must see the new value');
    assert.equal(counter.n, 2);
    await close();
  });

  it('keeps different query strings apart and never caches errors or failed writes', async () => {
    const redis = new FakeRedis();
    const counter = { n: 0, value: 1 };
    const { base, close } = await serve(appWith(new ReadCache(redis), counter));
    await fetch(`${base}/report?from=a`); await fetch(`${base}/report?from=b`);
    assert.equal(counter.n, 2);
    await fetch(`${base}/broken`); await fetch(`${base}/broken`);
    assert.equal(counter.n, 4, '500 responses are not cached');
    await fetch(`${base}/report?from=a`);
    await fetch(`${base}/bad-write`, { method: 'POST' });
    await fetch(`${base}/report?from=a`);
    assert.equal(counter.n, 4, 'a rejected write does not invalidate');
    await close();
  });

  it('treats the same query in a different parameter order as one entry', async () => {
    const counter = { n: 0, value: 3 };
    const { base, close } = await serve(appWith(new ReadCache(new FakeRedis()), counter));
    await fetch(`${base}/report?a=1&b=2`);
    await fetch(`${base}/report?b=2&a=1`);
    assert.equal(counter.n, 1);
    await close();
  });

  it('falls back to the handler when Redis is down, and still answers writes', async () => {
    const redis = new FakeRedis();
    redis.down = true;
    const counter = { n: 0, value: 5 };
    const { base, close } = await serve(appWith(new ReadCache(redis), counter));
    assert.equal(((await (await fetch(`${base}/report`)).json()) as { data: number }).data, 5);
    assert.equal(((await (await fetch(`${base}/report`)).json()) as { data: number }).data, 5);
    assert.equal(counter.n, 2);
    assert.equal((await fetch(`${base}/write`, { method: 'POST' })).status, 201);
    await close();
  });

  it('a write that lands while a read is being built cannot leave a stale entry reachable', async () => {
    const redis = new FakeRedis();
    const cache = new ReadCache(redis);
    const before = await cache.lookup('b1', '/r');
    await cache.bump('b1'); // a write commits while the read is still running
    await cache.store('b1', before.version, '/r', 30, 'stale');
    const after = await cache.lookup('b1', '/r');
    assert.equal(after.hit, false);
  });

  it('is a no-op when disabled', async () => {
    const off = new ReadCache(null);
    assert.equal(off.enabled, false);
    assert.equal((await off.lookup('b', 'k')).hit, false);
    await off.store('b', '0', 'k', 1, 'x');
    await off.bump('b');
  });

  it('the factory needs the flag AND both values', () => {
    assert.equal(createReadCache({ CACHE_ENABLED: false, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' }).enabled, false);
    assert.equal(createReadCache({ CACHE_ENABLED: true, UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: 't' }).enabled, false);
    assert.equal(createReadCache({ CACHE_ENABLED: true, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' }).enabled, true);
  });

  it('config treats blank .env placeholders as unset', () => {
    const cfg = loadConfig({ CACHE_ENABLED: '0', UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', CLOUD_URL: '', DEVICE_TOKEN: '' } as NodeJS.ProcessEnv);
    assert.equal(cfg.CACHE_ENABLED, false);
    assert.equal(cfg.UPSTASH_REDIS_REST_URL, undefined);
    assert.equal(cfg.CLOUD_URL, undefined);
    assert.equal(loadConfig({ CACHE_ENABLED: '1' } as NodeJS.ProcessEnv).CACHE_ENABLED, true);
    assert.throws(() => loadConfig({ CLOUD_URL: 'http://cloud.example.com' } as NodeJS.ProcessEnv), /https/);
    assert.equal(loadConfig({ CLOUD_URL: 'https://cloud.example.com' } as NodeJS.ProcessEnv).CLOUD_URL, 'https://cloud.example.com');
    assert.equal(loadConfig({ CLOUD_URL: 'http://localhost:4000' } as NodeJS.ProcessEnv).CLOUD_URL, 'http://localhost:4000');
  });
});

describe('UpstashClient', () => {
  it('never throws: bad status, bad body, network error and timeout all give null', async () => {
    const mk = (f: typeof fetch, ms = 50) => new UpstashClient('https://x.upstash.io/', 't', ms, f);
    assert.equal(await mk((async () => new Response('nope', { status: 500 })) as typeof fetch).pipeline([['GET', 'a']]), null);
    assert.equal(await mk((async () => new Response('not json', { status: 200 })) as typeof fetch).pipeline([['GET', 'a']]), null);
    assert.equal(await mk((async () => { throw new Error('offline'); }) as typeof fetch).pipeline([['GET', 'a']]), null);
    const slow = ((_u: unknown, init?: RequestInit) => new Promise((_res, rej) => { init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))); })) as typeof fetch;
    assert.equal(await mk(slow, 20).pipeline([['GET', 'a']]), null);
  });

  it('sends the pipeline with the bearer token and maps results', async () => {
    let seen: { url: string; auth: string | null; body: string } | null = null;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, auth: (init.headers as Record<string, string>)['Authorization'] ?? null, body: String(init.body) };
      return new Response(JSON.stringify([{ result: 'v' }, { error: 'boom' }, { result: null }]), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await new UpstashClient('https://x.upstash.io/', 'tok', 100, f).pipeline([['GET', 'a'], ['GET', 'b'], ['GET', 'c']]);
    assert.deepEqual(out, ['v', null, null]);
    assert.equal(seen!.url, 'https://x.upstash.io/pipeline');
    assert.equal(seen!.auth, 'Bearer tok');
    assert.equal(seen!.body, '[["GET","a"],["GET","b"],["GET","c"]]');
  });
});

describe('LoginThrottle', () => {
  function setup(nowIso: string) {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), 'dawlance-lt-')), 't.db'));
    runMigrations(db, fileURLToPath(new URL('../src/db/migrations', import.meta.url)), () => nowIso);
    // login_attempts exists only in the web (Postgres) schema; apply that migration's SQL to the test database
    db.exec(readFileSync(fileURLToPath(new URL('../src/db/migrations-pg/007_report_indexes.sql', import.meta.url)), 'utf8'));
    return (iso: string) => new LoginThrottle(new LoginAttemptRepository(new SqliteDriver(db)), new FixedClock(iso));
  }

  it('blocks after the limit, is per ip+email, resets on success and when the window passes', async () => {
    const at = setup('2026-12-24T10:00:00.000Z');
    const t = at('2026-12-24T10:00:00.000Z');
    const key = LoginThrottle.keyFor('1.2.3.4', ' Owner@Shop.pk ');
    assert.equal(key, '1.2.3.4|owner@shop.pk');
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i += 1) await t.recordFailure(key);
    assert.equal(await t.isBlocked(key), false);
    await t.recordFailure(key);
    assert.equal(await t.isBlocked(key), true);
    assert.equal(await t.isBlocked(LoginThrottle.keyFor('9.9.9.9', 'owner@shop.pk')), false);

    await t.recordSuccess(key);
    assert.equal(await t.isBlocked(key), false);

    for (let i = 0; i < MAX_FAILED_LOGINS; i += 1) await t.recordFailure(key);
    assert.equal(await t.isBlocked(key), true);
    const later = at(new Date(Date.parse('2026-12-24T10:00:00.000Z') + (LOGIN_WINDOW_MINUTES + 1) * 60_000).toISOString());
    assert.equal(await later.isBlocked(key), false, 'window expired');
    await later.recordFailure(key);
    assert.equal(await later.isBlocked(key), false, 'a new window starts at 1 failure, not 11');
  });
});

import { runtimeDatabaseUrl } from '../src/db/poolUrl.js';

describe('runtimeDatabaseUrl: the website must not use the 15-client session pooler', () => {
  const pooler = 'postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
  it('switches a Supabase pooler address from the session port to the transaction port', () => {
    assert.equal(runtimeDatabaseUrl({ DATABASE_URL: pooler }), 'postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres');
    assert.equal(runtimeDatabaseUrl({ DATABASE_URL: pooler.replace(':5432', '') }), 'postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres');
  });
  it('keeps query parameters and credentials intact', () => {
    const out = runtimeDatabaseUrl({ DATABASE_URL: `${pooler}?sslmode=require` })!;
    assert.match(out, /:6543\/postgres\?sslmode=require$/);
    assert.match(out, /postgres\.abc:pw@/);
  });
  it('an explicit pool address always wins', () => {
    assert.equal(runtimeDatabaseUrl({ DATABASE_POOL_URL: 'postgresql://x@h:6543/db', DATABASE_URL: pooler }), 'postgresql://x@h:6543/db');
  });
  it('leaves everything else exactly as given (already 6543, a direct database, a local one, nothing at all)', () => {
    const tx = pooler.replace(':5432', ':6543');
    assert.equal(runtimeDatabaseUrl({ DATABASE_URL: tx }), tx);
    for (const u of ['postgresql://postgres:pw@db.abc.supabase.co:5432/postgres', 'postgres://postgres:pw@localhost:5432/dawlance']) assert.equal(runtimeDatabaseUrl({ DATABASE_URL: u }), u);
    assert.equal(runtimeDatabaseUrl({}), undefined);
    assert.equal(runtimeDatabaseUrl({ DATABASE_URL: 'not a url' }), 'not a url');
    assert.equal(runtimeDatabaseUrl({ DATABASE_POOL_URL: '  ', DATABASE_URL: pooler }), pooler.replace(':5432', ':6543'));
  });
});
