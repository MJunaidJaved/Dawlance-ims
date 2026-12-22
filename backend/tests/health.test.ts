import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, unlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { FixedClock } from '../src/utils/dates.js';
import { JsonLogger } from '../src/utils/logger.js';

test('GET /api/health returns 200 with status ok', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-health-'));
  const dbPath = join(dir, 'test.sqlite');
  const db = openDatabase(dbPath);
  runMigrations(db);

  const logger = new JsonLogger('error');
  const clock = new FixedClock('2026-12-10T09:00:00.000Z');
  const { app } = createApp({ db, logger, clock });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    db.close();
    assert.fail('server did not bind to a numeric port');
  }

  try {
    const res = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { data: { status: string; now: string } };
    assert.equal(body.data.status, 'ok');
    assert.equal(body.data.now, '2026-12-10T09:00:00.000Z');
  } finally {
    server.close();
    db.close();
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmSync(dir, { recursive: true, force: true });
  }
});
