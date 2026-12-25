// Runs the REAL web API (api/index.ts) against a REAL Postgres, with a stand-in for Supabase sign-in.
// Usage (from backend/): node --import tsx scripts/pg-sim.mjs      (needs `embedded-postgres` installed anywhere resolvable;
// set EMBEDDED_PG_DIR to the folder whose node_modules contains it)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(join(process.env.EMBEDDED_PG_DIR ?? process.cwd(), 'x.js'));
const EmbeddedPostgres = require('embedded-postgres').default;
const pg = require('pg');

const PG_PORT = 54329;
const dataDir = mkdtempSync(join(tmpdir(), 'dawlance-pgsim-'));
const server = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'pw', port: PG_PORT, persistent: false });
await server.initialise();
await server.start();
await server.createDatabase('dawlance');
const DATABASE_URL = `postgres://postgres:pw@localhost:${PG_PORT}/dawlance`;

// --- stand-in for Supabase Auth: serves the public key; we sign our own tokens ---
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'sim-key', alg: 'ES256', use: 'sig' };
const jwks = createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); });
await new Promise(r => jwks.listen(0, '127.0.0.1', r));
const SUPABASE_URL = `http://127.0.0.1:${jwks.address().port}`;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token() {
  const head = b64({ alg: 'ES256', kid: 'sim-key', typ: 'JWT' });
  const body = b64({ sub: 'sim-user', email: 'owner@shop.pk', exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}

process.env.DB_DRIVER = 'postgres';
process.env.DATABASE_URL = DATABASE_URL;
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.JWT_SECRET = 'a-real-secret-for-the-simulation';
process.env.VERCEL = '1';

// schema + base data exactly as a deployed site would have before the first request
const { migratePg } = await import('../src/db/migratePg.ts');
const pool = new pg.Pool({ connectionString: DATABASE_URL });
await migratePg(pool);
const NOW = new Date().toISOString();
await pool.query(`INSERT INTO branches (id, code, name, is_active, created_at, updated_at) VALUES ('b1','B1','Main',1,$1,$1)`, [NOW]);
await pool.query(`INSERT INTO devices (id, branch_id, code, name, status, max_offline_hours, created_at, updated_at) VALUES ('web1','b1','WEB','Website','active',72,$1,$1)`, [NOW]);
await pool.query(`INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at) VALUES ('r1','Owner','[]',1,$1,$1)`, [NOW]);
await pool.query(`INSERT INTO users (id, full_name, username, password_hash, role_id, all_branches, is_active, created_at, updated_at) VALUES ('sim-user','Owner','owner','x','r1',1,1,$1,$1)`, [NOW]);
await pool.query(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('cat1','Refrigerators',$1,$1)`, [NOW]);
await pool.query(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, reorder_level, is_serialized, created_at, updated_at) VALUES ('p1','cat1','F-100','Fridge 100',7000000,10000000,2,0,$1,$1),('p2','cat1','F-200','Fridge 200',5000000,8000000,1,0,$1,$1)`, [NOW]);
await pool.query(`INSERT INTO stock_movements (id, branch_id, product_id, qty_change, movement_type, created_by, device_id, created_at) VALUES ('m1','b1','p1',10,'purchase','sim-user','web1',$1),('m2','b1','p2',5,'purchase','sim-user','web1',$1)`, [NOW]);

const { default: handler } = await import('../api/index.ts');
const app = createServer((req, res) => handler(req, res));
await new Promise(r => app.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${app.address().port}`;
const H = { 'content-type': 'application/json', authorization: `Bearer ${token()}` };
const call = async (method, path, body) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
};

const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0]]); }
};

export { call, check, results, pool, server, app, jwks, BASE, H };
if (process.argv[1].endsWith('pg-sim.mjs')) {
  const { runScenarios } = await import('./pg-scenarios.mjs');
  await runScenarios({ call, check, pool, assert });
  for (const r of results) console.log(r.join(' | '));
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  app.close(); jwks.close(); await pool.end(); await server.stop();
  process.exit(failed ? 1 : 0);
}
