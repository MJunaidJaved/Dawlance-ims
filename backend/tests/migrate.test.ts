import test from 'node:test';
import assert from 'node:assert/strict';
import { unlinkSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { UnitOfWork } from '../src/db/transaction.js';

function countObjects(db: ReturnType<typeof openDatabase>, type: 'table' | 'view'): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM sqlite_master
       WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations'`,
    )
    .get(type) as { n: number };
  return row.n;
}

test('runMigrations creates the full schema on a fresh DB', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-mig-'));
  const dbPath = join(dir, 'test.sqlite');
  const db = openDatabase(dbPath);
  try {
    const applied = runMigrations(db);
    assert.ok(applied.length >= 1, 'at least one migration should be applied');
    assert.equal(countObjects(db, 'table'), 50); // 43 + catalog (3) + expenses + sync_control + sync_parked + sync_credentials
    assert.equal(countObjects(db, 'view'), 6);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runMigrations is idempotent — second run applies nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-mig-'));
  const dbPath = join(dir, 'test.sqlite');
  try {
    const db = openDatabase(dbPath);
    const first = runMigrations(db);
    const second = runMigrations(db);
    assert.ok(first.length >= 1);
    assert.equal(second.length, 0);
    db.close();
  } finally {
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WAL journal_mode and foreign_keys ON are active', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-mig-'));
  const dbPath = join(dir, 'test.sqlite');
  try {
    const db = openDatabase(dbPath);
    const jm = db.pragma('journal_mode', { simple: true });
    const fk = db.pragma('foreign_keys', { simple: true });
    assert.equal(String(jm).toLowerCase(), 'wal');
    assert.equal(fk, 1);
    db.close();
  } finally {
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('UnitOfWork.run joins an open transaction instead of nesting', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-uow-'));
  const dbPath = join(dir, 'test.sqlite');
  try {
    const db = openDatabase(dbPath);
    runMigrations(db);
    const uow = new UnitOfWork(db);

    const wasInTx: boolean[] = [];
    uow.run(() => {
      wasInTx.push(db.inTransaction);
      uow.run(() => {
        wasInTx.push(db.inTransaction);
      });
    });
    assert.deepEqual(wasInTx, [true, true]);
    assert.equal(db.inTransaction, false);
    db.close();
  } finally {
    if (existsSync(dbPath)) unlinkSync(dbPath);
    rmSync(dir, { recursive: true, force: true });
  }
});
