// Development-only: exercises the cloud sync server's real SQL (push, pull, the sync_log triggers) on a real Postgres
// together with the real web API. Not shipped. From backend/: EMBEDDED_PG_DIR=<dir with embedded-postgres> node --import tsx ../scripts/pg-sync-sim.mjs
import assert from 'node:assert/strict';
const sim = await import('../backend/scripts/pg-sim.mjs');
const { call, check, results, pool, app, jwks, server } = sim;
const { SyncRepository } = await import('../cloud/src/repositories/sync.repository.ts');
const { PushService } = await import('../cloud/src/services/push.service.ts');
const { PullService } = await import('../cloud/src/services/pull.service.ts');

const logger = { debug() {}, info() {}, warn() {}, error() {} };
const repo = new SyncRepository(pool);
const push = new PushService(pool, repo, { runAll: async () => [] }, logger);
const pull = new PullService(repo);
const NOW = new Date().toISOString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cust = (id, name, updated = NOW) => ({ id, customer_code: `C-${id}`, full_name: name, phone: `03${id.length}${name.length}${Math.random().toString().slice(2, 8)}`, status: 'active', created_by: 'sim-user', device_id: 'web1', created_at: NOW, updated_at: updated });
const row = (seq, tableName, payload) => ({ seq, tableName, recordId: payload.id, operation: 'insert', payload });
const logCount = async (where = '1=1', args = []) => (await pool.query(`SELECT COUNT(*)::int AS c FROM sync_log WHERE ${where}`, args)).rows[0].c;

// the web API creates a real sale first, so the pulls below carry real, mixed-table data
await call('POST', '/api/sales', { saleType: 'cash', saleDate: NOW.slice(0, 10), items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }] });

await check('PUSH stores rows and reports ok per row; the trigger logs them under the pushing device', async () => {
  const out = await push.applyBatch([row(1, 'customers', cust('s1', 'Pushed One'))], 'pc-1');
  assert.deepEqual(out.results.map(r => r.status), ['ok']);
  assert.equal(await logCount(`table_name='customers' AND record_id='s1' AND device_id='pc-1'`), 1);
});
await check('PUSH replay: duplicate/ok with NO new log row (nothing changed, nothing to broadcast)', async () => {
  const before = await logCount();
  const out = await push.applyBatch([row(1, 'customers', cust('s1', 'Pushed One'))], 'pc-1');
  assert.ok(['duplicate'].includes(out.results[0].status), out.results[0].status);
  assert.equal(await logCount(), before);
});
await check('PUSH a stale edit is ignored; a newer edit wins and is logged once', async () => {
  const newer = new Date(Date.now() + 60_000).toISOString();
  await push.applyBatch([{ ...row(2, 'customers', cust('s1', 'Newer Name', newer)), operation: 'update' }], 'pc-1');
  const stale = await push.applyBatch([{ ...row(3, 'customers', cust('s1', 'Stale Name', NOW)), operation: 'update' }], 'pc-1');
  assert.equal(stale.results[0].status, 'duplicate');
  assert.equal((await pool.query(`SELECT full_name FROM customers WHERE id='s1'`)).rows[0].full_name, 'Newer Name');
});
await check('PUSH batch: parents before children even when sent children-first; FK miss and unique clash answered per row', async () => {
  const sale = { id: 'ps1', sale_no: 'B1-PC1-S000900', branch_id: 'b1', customer_id: 's1', sale_type: 'credit', sale_date: NOW.slice(0, 10), salesperson_id: 'sim-user', subtotal_cash_price: 100, discount_amount: 0, markup_amount: 0, total_payable: 100, created_by: 'sim-user', device_id: 'web1', created_at: NOW };
  const item = { id: 'psi1', sale_id: 'ps1', product_id: 'p1', quantity: 1, unit_cash_price: 100, unit_sale_price: 100, unit_cost: 50, line_discount: 0, line_total: 100 };
  const orphan = { id: 'psi2', sale_id: 'no-such-sale', product_id: 'p1', quantity: 1, unit_cash_price: 1, unit_sale_price: 1, unit_cost: 1, line_discount: 0, line_total: 1 };
  const clash = { ...sale, id: 'ps2' }; // same sale_no, different id
  const out = await push.applyBatch([row(10, 'sale_items', item), row(11, 'sale_items', orphan), row(12, 'sales', sale), row(13, 'sales', clash)], 'pc-1');
  const by = Object.fromEntries(out.results.map(r => [r.seq, r.status]));
  assert.deepEqual(by, { 10: 'ok', 11: 'retry', 12: 'ok', 13: 'rejected' }, JSON.stringify(out.results));
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS c FROM sale_items WHERE id='psi1'`)).rows[0].c, 1, 'good rows in the same batch were kept');
});
await check('PUSH unknown table / unknown column are handled (rejected / dropped), never crash the batch', async () => {
  const out = await push.applyBatch([row(20, 'sync_log', { id: 'x' }), row(21, 'categories', { id: 'kx', name: 'KX', created_at: NOW, updated_at: NOW, some_future_column: 'ignored' })], 'pc-1');
  assert.deepEqual(out.results.map(r => r.status), ['rejected', 'ok']);
});

await check('PULL (after the safety delay): another device receives web + pushed rows, not its own', async () => {
  await sleep(3500);
  const p2 = await pull.pull('0', 'pc-2', 500);
  const tables = new Set(p2.rows.map(r => r.tableName));
  for (const t of ['sales', 'sale_items', 'payments', 'stock_movements', 'customers']) assert.ok(tables.has(t), `pc-2 should get ${t}: ${[...tables]}`);
  const p1 = await pull.pull('0', 'pc-1', 500);
  assert.ok(!p1.rows.some(r => r.recordId === 's1'), 'pc-1 does not get its own customer back');
  assert.ok(p1.rows.some(r => r.tableName === 'sales'), 'but does get the web sale');
});
await check('PULL pages with a cursor, never repeats, never skips, and reports hasMore', async () => {
  const all = await pull.pull('0', 'pc-9', 500);
  let cursor = '0'; const seen = []; let pages = 0;
  for (;;) {
    const page = await pull.pull(cursor, 'pc-9', 7);
    seen.push(...page.rows.map(r => `${r.tableName}:${r.recordId}`)); cursor = page.nextCursor; pages += 1;
    if (!page.hasMore) break;
    assert.ok(pages < 100);
  }
  assert.equal(new Set(seen).size, seen.length, 'no duplicates across pages');
  assert.equal(seen.length, all.rows.length, 'same rows as one big page');
  assert.ok(pages > 1);
});
await check('PULL hides the last few seconds (a late commit can never be skipped)', async () => {
  await push.applyBatch([row(30, 'categories', { id: 'fresh', name: 'Fresh', created_at: NOW, updated_at: NOW })], 'pc-1');
  const p = await pull.pull('0', 'pc-2', 500);
  assert.ok(!p.rows.some(r => r.recordId === 'fresh'), 'a row logged a moment ago is held back');
  await sleep(3500);
  assert.ok((await pull.pull('0', 'pc-2', 500)).rows.some(r => r.recordId === 'fresh'), 'and delivered once it is safely old');
});
await check('PULL returns each record once, in its latest state', async () => {
  const all = await pull.pull('0', 'pc-2', 500);
  const c = all.rows.filter(r => r.recordId === 's1');
  assert.equal(c.length, 1);
  assert.equal(c[0].payload.full_name, 'Newer Name');
});
await check('PULL payload from Postgres can be applied by the desktop applier (types survive the trip)', async () => {
  const all = await pull.pull('0', 'pc-2', 500);
  const asJson = JSON.parse(JSON.stringify(all)); // what the desktop receives over HTTP
  const { default: Database } = await import('better-sqlite3');
  const { runMigrations } = await import('../backend/src/db/migrate.ts');
  const { installSyncTriggers } = await import('../backend/src/sync/triggers.ts');
  const { SyncApplier } = await import('../backend/src/sync/applier.ts');
  const db = new Database(':memory:'); db.pragma('foreign_keys = ON');
  const { fileURLToPath } = await import('node:url');
  runMigrations(db, fileURLToPath(new URL('../backend/src/db/migrations', import.meta.url)), () => NOW);
  installSyncTriggers(db);
  db.exec(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('seed-b','SB','Seed',1,'${NOW}','${NOW}'); INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('pc-2','seed-b','PC2','PC','active',72,'${NOW}','${NOW}'); DELETE FROM sync_outbox;`);
  const out = new SyncApplier(db, logger).apply(asJson.rows, { deviceId: 'pc-2', value: asJson.nextCursor });
  // rows parked here are legitimate only if their parents are not in this data set; report them
  const parked = db.prepare('SELECT table_name, record_id, error FROM sync_parked').all();
  assert.equal(parked.length, 0, `nothing should be parked: ${JSON.stringify(parked.slice(0, 3))}`);
  assert.ok(out.applied >= 15, `applied ${out.applied}`);
  assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM sales`).get().c >= 1, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get().c, 0, 'pulled rows are not echoed back');
});

for (const r of results.filter(x => !x[1].startsWith('SUPPLIER'))) if (r[1].match(/^(PUSH|PULL)/)) console.log(r.join(' | '));
const failed = results.filter(r => r[0] === 'FAIL' && /^(PUSH|PULL)/.test(r[1])).length;
console.log(`\nsync: ${results.filter(r => /^(PUSH|PULL)/.test(r[1])).length - failed} passed, ${failed} failed`);
app.close(); jwks.close(); await pool.end(); await server.stop();
process.exit(failed ? 1 : 0);
