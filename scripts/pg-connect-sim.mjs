// Development-only: a brand-new desktop database joins the website (real web API + real Postgres + real SQLite) and
// must end up identical to it, then stay identical both ways. From backend/:
//   EMBEDDED_PG_DIR=<dir> node --import tsx ../scripts/pg-connect-sim.mjs
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const sim = await import('../backend/scripts/pg-sim.mjs');
const { call, check, results, pool, app, jwks, server, BASE, H } = sim;
const { default: Database } = await import('better-sqlite3');
const { runMigrations } = await import('../backend/src/db/migrate.ts');
const { installSyncTriggers } = await import('../backend/src/sync/triggers.ts');
const { seedFirstRun } = await import('../backend/src/data/seed-first-run.ts');
const { SyncSetupService } = await import('../backend/src/services/syncSetup.service.ts');
const { SyncRuntime, SyncCredentialsStore } = await import('../backend/src/sync/runtime.ts');
const { AuthDeviceRepository } = await import('../backend/src/repositories/authLookup.repository.ts');
const { Pbkdf2Hasher } = await import('../backend/src/utils/password.ts');
const { SqliteDriver } = await import('../backend/src/db/sqliteDriver.ts');

const logger = { debug() {}, info() {}, warn() {}, error() {} };
const NOW = new Date().toISOString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jwt = H.authorization.replace('Bearer ', '');
const fakeFetch = (url, init) => String(url).endsWith('/api/auth/login')
  ? Promise.resolve(Response.json(JSON.parse(init.body).password === 'right' ? { data: { token: jwt } } : { error: { code: 'AUTH_FAILED', message: 'Invalid credentials' } }, { status: JSON.parse(init.body).password === 'right' ? 200 : 401 }))
  : fetch(url, init);

function freshDesktop() {
  const db = new Database(join(mkdtempSync(join(tmpdir(), 'dawlance-connect-')), 'app.db'));
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  installSyncTriggers(db);
  seedFirstRun(db); // the placeholder branch/device/admin a fresh install creates for itself
  const store = new SyncCredentialsStore(db);
  const runtime = new SyncRuntime(db, logger, store);
  const svc = new SyncSetupService(db, logger, store, runtime, new Pbkdf2Hasher(), () => { db.backedUp = true; }, fakeFetch);
  return { db, store, runtime, svc };
}
const cycle = async d => { await d.runtime.current.cycle(); };

// real data on the website first: a web sale, a customer, an expense-like record
await call('POST', '/api/customers', { fullName: 'Web Customer', phone: '03001234567' });
await call('POST', '/api/sales', { saleType: 'cash', saleDate: NOW.slice(0, 10), items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }] });
await sleep(3500);

let A;
await check('CONNECT refuses a wrong password and leaves the new PC untouched', async () => {
  A = freshDesktop();
  const before = A.db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  await assert.rejects(A.svc.connect({ siteUrl: BASE, email: 'owner@shop.pk', password: 'wrong' }), e => e.code === 'AUTH_FAILED');
  assert.equal(A.db.prepare('SELECT COUNT(*) AS c FROM users').get().c, before);
  assert.equal(A.store.get(), undefined);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM device_credentials')).rows[0].c, 0, 'a failed login registers nothing');
});
await check('CONNECT a brand-new install: every synced table matches the website exactly', async () => {
  const out = await A.svc.connect({ siteUrl: BASE, email: 'owner@shop.pk', password: 'right' });
  assert.ok(out.verify.inSync, JSON.stringify(out.verify.tables.filter(t => !t.match)));
  assert.equal(out.verify.waitingToSend, 0);
  assert.equal(out.verify.parked, 0);
  assert.ok(out.rows >= 10);
  assert.equal(A.db.prepare('SELECT COUNT(*) AS c FROM sales').get().c, 1);
  assert.equal(A.db.prepare('SELECT COUNT(*) AS c FROM customers').get().c, 1);
  assert.equal(A.db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get().c, 0, 'nothing is echoed back to the website');
  assert.equal(A.db.pragma('foreign_key_check').length, 0);
});
await check('CONNECT gave this PC its own device row and sign-ins use it', async () => {
  const c = A.store.get();
  assert.ok(c.deviceId);
  assert.equal((await pool.query('SELECT code FROM devices WHERE id=$1', [c.deviceId])).rows[0].code, 'PC1');
  const dev = await new AuthDeviceRepository(new SqliteDriver(A.db), () => A.store.get()?.deviceId).findFirst();
  assert.equal(dev.id, c.deviceId);
});
await check('CONNECT twice is refused; an install that already has sales is refused', async () => {
  await assert.rejects(A.svc.connect({ siteUrl: BASE, email: 'x@y.z', password: 'right' }), e => e.code === 'ALREADY_CONNECTED');
  const B = freshDesktop();
  B.db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES ('c-old','C-OLD','Old','0300111',?,(SELECT id FROM users LIMIT 1),(SELECT id FROM devices LIMIT 1),?,?)`).run('active', NOW, NOW);
  await assert.rejects(B.svc.connect({ siteUrl: BASE, email: 'x@y.z', password: 'right' }), e => e.code === 'NOT_A_NEW_INSTALL');
  assert.equal(B.db.prepare('SELECT COUNT(*) AS c FROM customers').get().c, 1, 'its data is untouched');
});
await check('TWO-WAY: a customer made on the PC reaches the website; one made on the website reaches the PC; still identical', async () => {
  const c = A.store.get();
  A.db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES ('pc-cust','C-PC1','PC Customer','03009998887','active',(SELECT id FROM users LIMIT 1),?,?,?)`).run(c.deviceId, NOW, NOW);
  await call('POST', '/api/customers', { fullName: 'Second Web Customer', phone: '03007654321' });
  await sleep(3500);
  await cycle(A); await cycle(A);
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS c FROM customers WHERE id='pc-cust'`)).rows[0].c, 1);
  assert.equal(A.db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE full_name='Second Web Customer'`).get().c, 1);
  await sleep(3500); await cycle(A);
  const v = await A.svc.verify();
  assert.ok(v.inSync, JSON.stringify(v.tables.filter(t => !t.match)));
});
await check('A SECOND new install also matches (gets its own device code, sees the first PC’s data)', async () => {
  const B = freshDesktop();
  const out = await B.svc.connect({ siteUrl: BASE, email: 'owner@shop.pk', password: 'right' });
  assert.ok(out.verify.inSync, JSON.stringify(out.verify.tables.filter(t => !t.match)));
  assert.equal(out.deviceCode, 'PC2');
  assert.equal(B.db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE id='pc-cust'`).get().c, 1);
});
await check('VERIFY notices a difference (a record changed on the website only)', async () => {
  await pool.query(`UPDATE customers SET full_name='Edited On Web', updated_at=$1 WHERE id='pc-cust'`, [new Date(Date.now() + 5000).toISOString()]);
  const v = await A.svc.verify();
  assert.equal(v.inSync, false);
  assert.ok(v.tables.some(t => t.table === 'customers' && !t.match));
});
await check('SYNC LOG ECHO: this PC’s own push is not sent back to it', async () => {
  await sleep(3500); await cycle(A);
  assert.equal(A.db.prepare(`SELECT full_name FROM customers WHERE id='pc-cust'`).get().full_name, 'Edited On Web');
  assert.equal(A.db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get().c, 0);
});

const OWNER = { userId: 'u', isOwner: true };
await check('FULL SYNC needs the admin password and an owner', async () => {
  const uid = A.db.prepare(`SELECT id FROM users LIMIT 1`).get().id;
  A.db.prepare(`UPDATE sync_control SET applying=1`).run(); A.db.prepare('UPDATE users SET password_hash=?').run(new Pbkdf2Hasher().hash('admin123')); A.db.prepare(`UPDATE sync_control SET applying=0`).run();
  await assert.rejects(A.svc.fullSync({ userId: uid, isOwner: true }, { password: 'nope' }), e => e.code === 'WRONG_PASSWORD');
  await assert.rejects(A.svc.fullSync({ userId: uid, isOwner: false }, { password: 'admin123' }), e => e.code === 'PERMISSION_DENIED');
});
await check('FULL SYNC repairs a PC that lost records and a website that lost records, then everything matches', async () => {
  const uid = A.db.prepare(`SELECT id FROM users LIMIT 1`).get().id;
  A.db.prepare(`UPDATE sync_control SET applying=1`).run(); A.db.prepare('UPDATE users SET password_hash=?').run(new Pbkdf2Hasher().hash('admin123')); A.db.prepare(`UPDATE sync_control SET applying=0`).run();
  // damage both sides without going through sync: one record vanishes locally, another vanishes on the website
  A.db.prepare(`UPDATE sync_control SET applying=1`).run();
  A.db.prepare(`DELETE FROM customers WHERE full_name='Second Web Customer'`).run();
  A.db.prepare(`UPDATE sync_control SET applying=0`).run();
  await pool.query(`DELETE FROM customers WHERE id='pc-cust'`);
  const before = await A.svc.verify();
  assert.equal(before.inSync, false);
  const out = await A.svc.fullSync({ userId: uid, isOwner: true }, { password: 'admin123' });
  assert.ok(out.inSync, JSON.stringify(out.tables.filter(t => !t.match)));
  assert.equal(A.db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE full_name='Second Web Customer'`).get().c, 1);
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS c FROM customers WHERE id='pc-cust'`)).rows[0].c, 1);
});
await check('FULL SYNC on a PC with its own records: refused unless replacing is chosen; then backed up and replaced', async () => {
  const B = freshDesktop();
  B.db.prepare(`INSERT INTO customers (id, customer_code, full_name, phone, status, created_by, device_id, created_at, updated_at) VALUES ('c-old','C-OLD','Old','0300111',?,(SELECT id FROM users LIMIT 1),(SELECT id FROM devices LIMIT 1),?,?)`).run('active', NOW, NOW);
  const uid = B.db.prepare(`SELECT id FROM users WHERE username='admin'`).get().id;
  const site = { siteUrl: BASE, email: 'owner@shop.pk', websitePassword: 'right', password: 'admin123' };
  await assert.rejects(B.svc.fullSync({ userId: uid, isOwner: true }, site), e => e.code === 'NOT_A_NEW_INSTALL');
  assert.equal(B.db.backedUp, undefined);
  const out = await B.svc.fullSync({ userId: uid, isOwner: true }, { ...site, replaceExisting: true });
  assert.equal(B.db.backedUp, true, 'a backup was made first');
  assert.ok(out.inSync && out.joined);
  assert.equal(B.db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE id='c-old'`).get().c, 0);
});

for (const r of results) console.log(r.join(' | '));
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\nconnect: ${results.length - failed} passed, ${failed} failed`);
app.close(); jwks.close(); await pool.end(); await server.stop();
process.exit(failed ? 1 : 0);
