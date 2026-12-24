import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { FixedClock } from '../src/utils/dates.js';
import { Pbkdf2Hasher } from '../src/utils/password.js';
import { BackupRepository } from '../src/repositories/backup.repository.js';
import { BackupService } from '../src/backup/backup.service.js';
import { ALL_PERMISSIONS } from '../src/auth/permissions.js';

const MIG = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

describe('Phase 8 — reports, expenses, closings, returns, sync and backups over HTTP', () => {
  let server: http.Server;
  let base = '';
  let token = '';
  let limitedToken = '';
  const H = (t: string) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${t}` });

  before(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dawlance-p8-'));
    const dbPath = join(dir, 'p8.db');
    const db = openDatabase(dbPath);
    const now = '2026-12-24T10:00:00.000Z';
    runMigrations(db, MIG, () => now);
    const clock = new FixedClock(now);
    const hasher = new Pbkdf2Hasher();
    db.prepare(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('b1','B1','Main',1,?,?)`).run(now, now);
    db.prepare(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('d1','b1','PC1','PC','active',72,?,?)`).run(now, now);
    db.prepare(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r-owner','Owner',?,1,?,?)`).run(JSON.stringify(ALL_PERMISSIONS), now, now);
    db.prepare(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r-lim','Limited',?,0,?,?)`).run(JSON.stringify(['sale.read']), now, now);
    for (const [id, role, un] of [['u1', 'r-owner', 'owner'], ['u2', 'r-lim', 'limited']] as const) {
      db.prepare(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES (?,?,?,?,?,1,1,?,?)`)
        .run(id, un, un, hasher.hash('pass123'), role, now, now);
    }
    const backupService = new BackupService(new BackupRepository(db), dbPath, clock);
    const { app, ctx } = createApp({ db, clock, backupService });
    token = (await ctx.authService.login('owner', 'pass123', 'd1')).token;
    limitedToken = (await ctx.authService.login('limited', 'pass123', 'd1')).token;
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  after(async () => { await new Promise<void>(r => server.close(() => r())); });

  it('analytics overview works and needs report.read', async () => {
    const ok = await fetch(`${base}/api/analytics/overview?from=2026-12-01&to=2026-12-31`, { headers: H(token) });
    assert.equal(ok.status, 200);
    const body = await ok.json() as { data: { totals: { revenue: number }; expenses: { amount: number } } };
    assert.equal(body.data.totals.revenue, 0);
    assert.equal(body.data.expenses.amount, 0);
    const denied = await fetch(`${base}/api/analytics/overview`, { headers: H(limitedToken) });
    assert.equal(denied.status, 403);
  });

  it('rejects bad dates and ranges with 400', async () => {
    const r = await fetch(`${base}/api/analytics/trends?from=2026-02-30&to=2026-03-01`, { headers: H(token) });
    assert.equal(r.status, 400);
    const r2 = await fetch(`${base}/api/analytics/trends?from=2026-12-10&to=2026-12-01`, { headers: H(token) });
    assert.equal(r2.status, 400);
  });

  it('product filter ids are ignored if they are not plain ids (no SQL injection path)', async () => {
    const r = await fetch(`${base}/api/analytics/overview?productId=${encodeURIComponent("x' OR '1'='1")}`, { headers: H(token) });
    assert.equal(r.status, 200);
  });

  it('expenses: validates, records, reports, and voiding is owner-only and one-time', async () => {
    const bad = await fetch(`${base}/api/expenses`, { method: 'POST', headers: H(token), body: JSON.stringify({ expenseDate: '2026-12-22', category: 'Rent', amount: 12.5, paidFromCash: true }) });
    assert.equal(bad.status, 400);
    const ok = await fetch(`${base}/api/expenses`, { method: 'POST', headers: H(token), body: JSON.stringify({ expenseDate: '2026-12-22', category: 'Rent', amount: 5000000, paidFromCash: true }) });
    assert.equal(ok.status, 201);
    const { data } = await ok.json() as { data: { id: string } };
    const rep = await (await fetch(`${base}/api/expenses?from=2026-12-01&to=2026-12-31`, { headers: H(token) })).json() as { data: { total: { amount: number } } };
    assert.equal(rep.data.total.amount, 5000000);
    const denied = await fetch(`${base}/api/expenses/${data.id}/void`, { method: 'POST', headers: H(limitedToken), body: JSON.stringify({ reason: 'oops' }) });
    assert.equal(denied.status, 403);
    const v1 = await fetch(`${base}/api/expenses/${data.id}/void`, { method: 'POST', headers: H(token), body: JSON.stringify({ reason: 'entered twice' }) });
    assert.equal(v1.status, 200);
    const v2 = await fetch(`${base}/api/expenses/${data.id}/void`, { method: 'POST', headers: H(token), body: JSON.stringify({ reason: 'again' }) });
    assert.equal(v2.status, 409);
  });

  it('cash position counts only cash expenses paid on that date', async () => {
    const r = await (await fetch(`${base}/api/analytics/cash-position?date=2026-12-22`, { headers: H(token) })).json() as { data: { expenses_cash: number } };
    assert.equal(r.data.expenses_cash, 0); // the only expense was voided in the previous test
  });

  it('day closing: rejects the old malformed body, accepts a valid one, refuses a second close', async () => {
    const old = await fetch(`${base}/api/closings`, { method: 'POST', headers: H(token), body: JSON.stringify({ closing_date: '2026-12-24' }) });
    assert.equal(old.status, 400);
    // the client may not set what the system says came in/out: extra fields are dropped and the server computes them
    const body = { businessDate: '2026-12-24', openingCash: 100000, systemCashIn: 999999, countedCash: 100000 };
    const ok = await fetch(`${base}/api/closings`, { method: 'POST', headers: H(token), body: JSON.stringify(body) });
    assert.equal(ok.status, 201);
    const again = await fetch(`${base}/api/closings`, { method: 'POST', headers: H(token), body: JSON.stringify(body) });
    assert.equal(again.status, 409);
    const hist = await (await fetch(`${base}/api/analytics/closing-history`, { headers: H(token) })).json() as { data: Array<{ difference: number }> };
    assert.equal(hist.data.length, 1);
    assert.equal(hist.data[0]!.difference, 0); // no cash moved today, so counted must equal the opening float
    assert.equal((hist.data[0] as unknown as { system_cash_in: number }).system_cash_in, 0); // 999999 from the client was ignored
  });

  it('day closing: a mismatch needs an explanation, enforced on the server', async () => {
    const body = { businessDate: '2026-12-23', openingCash: 100000, countedCash: 90000 };
    const r = await fetch(`${base}/api/closings`, { method: 'POST', headers: H(token), body: JSON.stringify(body) });
    assert.equal(r.status, 400);
    const ok = await fetch(`${base}/api/closings`, { method: 'POST', headers: H(token), body: JSON.stringify({ ...body, explanation: 'Rs 100 paid to the rickshaw, no slip' }) });
    assert.equal(ok.status, 201);
  });

  it('sale returns: body is validated before it reaches the service', async () => {
    const r = await fetch(`${base}/api/sale-returns`, { method: 'POST', headers: H(token), body: JSON.stringify({ saleId: 'x', items: [] }) });
    assert.equal(r.status, 400);
  });

  it('sync status reports not configured on a PC with no cloud, and force sync refuses', async () => {
    const s = await (await fetch(`${base}/api/sync/status`, { headers: H(token) })).json() as { data: { connection: string; configured: boolean; outbox_count: number } };
    assert.equal(s.data.connection, 'not_configured');
    assert.equal(s.data.configured, false);
    const f = await fetch(`${base}/api/sync/force`, { method: 'POST', headers: H(token) });
    assert.equal(f.status, 409);
    const c = await fetch(`${base}/api/sync/conflicts`, { headers: H(token) });
    assert.equal(c.status, 200);
  });

  it('backups: owner-only, create then list, bad names refused, restore needs a real database', async () => {
    const denied = await fetch(`${base}/api/backups`, { headers: H(limitedToken) });
    assert.equal(denied.status, 403);
    const made = await fetch(`${base}/api/backups`, { method: 'POST', headers: H(token) });
    assert.equal(made.status, 201);
    const st = await (await fetch(`${base}/api/backups`, { headers: H(token) })).json() as { data: { supported: boolean; backups: Array<{ name: string }> } };
    assert.equal(st.data.supported, true);
    assert.equal(st.data.backups.length, 1);
    const dl = await fetch(`${base}/api/backups/${st.data.backups[0]!.name}/download`, { headers: H(token) });
    assert.equal(dl.status, 200);
    assert.ok((await dl.arrayBuffer()).byteLength > 1000);
    const bad = await fetch(`${base}/api/backups/..%2Fp8.db/download`, { headers: H(token) });
    assert.ok(bad.status === 400 || bad.status === 404);
    const junk = await fetch(`${base}/api/backups/restore`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}` }, body: Buffer.from('not a database') });
    assert.equal(junk.status, 400);
  });
});
