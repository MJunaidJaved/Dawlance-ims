// The website must recover on its own if the database is unreachable when an instance starts (as happened when the
// connection limit was full). Starts the real handler with NO database, proves it reports BOOT_FAILED (with CORS headers),
// then brings the database up and proves the next request after the retry pause works, with no restart.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(join(process.env.EMBEDDED_PG_DIR ?? process.cwd(), 'x.js'));
const EmbeddedPostgres = require('embedded-postgres').default;

const port = await new Promise(r => { const n = netServer().listen(0, '127.0.0.1', () => { const p = n.address().port; n.close(() => r(p)); }); });
const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwks = createServer((_q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'ES256' }] })); });
await new Promise(r => jwks.listen(0, '127.0.0.1', r));
Object.assign(process.env, { DB_DRIVER: 'postgres', DATABASE_URL: `postgres://postgres:pw@127.0.0.1:${port}/dawlance`, SUPABASE_URL: `http://127.0.0.1:${jwks.address().port}`, SUPABASE_ANON_KEY: 'x', JWT_SECRET: 'boot-retry-sim-secret', VERCEL: '1' });

const { default: handler } = await import('../api/index.ts');
// Vercel gives the handler a request/response with Express-style helpers (status, json); an Express wrapper does the same here.
const { default: express } = await import('express');
const app = createServer(express().use((q, r) => { Promise.resolve(handler(q, r)).catch(e => { r.statusCode = 599; r.end(String(e)); }); }));
await new Promise(r => app.listen(0, '127.0.0.1', r));
const health = async () => { const r = await fetch(`http://127.0.0.1:${app.address().port}/api/health`, { headers: { origin: 'https://dawlance-ims-fin8.vercel.app' } }); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), body: await r.text() }; };

const first = await health();
console.log('database down   ->', first.status, first.body.slice(0, 80));
assert.equal(first.status, 500);
assert.match(first.body, /BOOT_FAILED/);
assert.ok(first.cors, 'the failure still carries CORS headers, so the browser can read the real error');

const dir = mkdtempSync(join(tmpdir(), 'dawlance-bootretry-'));
const pgServer = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port, persistent: false });
await pgServer.initialise(); await pgServer.start(); await pgServer.createDatabase('dawlance');

const early = await health();
console.log('db up, too soon ->', early.status, '(the retry pause has not passed yet; either answer is fine)');
await new Promise(r => setTimeout(r, 5500));
const later = await health();
console.log('after the pause ->', later.status, later.body.slice(0, 80));
assert.equal(later.status, 200, later.body);
console.log('\nPASS: the instance recovered by itself');
app.close(); jwks.close(); await pgServer.stop(); process.exit(0);
