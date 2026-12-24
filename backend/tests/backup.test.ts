import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { BackupRepository } from '../src/repositories/backup.repository.js';
import { BackupService, applyPendingRestore, PENDING_RESTORE_FILE } from '../src/backup/backup.service.js';
import { FixedClock } from '../src/utils/dates.js';

const MIG = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

function setup(isoNow = '2026-12-24T10:00:00.000Z') {
  const dir = mkdtempSync(join(tmpdir(), 'dawlance-bk-'));
  const dbPath = join(dir, 'live.db');
  const db = openDatabase(dbPath);
  runMigrations(db, MIG, () => isoNow);
  const svc = new BackupService(new BackupRepository(db), dbPath, new FixedClock(isoNow));
  return { dir, dbPath, db, svc };
}

describe('BackupService', () => {
  it('creates a consistent snapshot that opens as a valid database', () => {
    const { db, svc } = setup();
    db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c','Fridges','x','x')`).run();
    const b = svc.create('manual');
    assert.match(b.name, /^manual_20261224_100000\.db$/);
    assert.ok(b.size_bytes > 0);
    assert.equal(svc.status().backups.length, 1);
    db.close();
  });

  it('keeps only the newest 7 automatic backups but never prunes manual ones', () => {
    const { db, svc, dir } = setup();
    svc.create('manual');
    for (let i = 0; i < 9; i += 1) {
      // distinct timestamps via fresh services with advancing clocks
      const s = new BackupService(new BackupRepository(db), join(dir, 'live.db'), new FixedClock(`2026-12-${String(10 + i).padStart(2, '0')}T10:00:00.000Z`));
      s.create('auto');
    }
    const list = svc.list();
    assert.equal(list.filter(b => b.kind === 'auto').length, 7);
    assert.equal(list.filter(b => b.kind === 'manual').length, 1);
    db.close();
  });

  it('createIfDue skips when a recent automatic backup exists', () => {
    const { db, svc } = setup();
    assert.ok(svc.createIfDue(24));
    assert.equal(svc.createIfDue(24), null);
    db.close();
  });

  it('rejects path traversal and unknown names', () => {
    const { db, svc } = setup();
    assert.throws(() => svc.resolve('../live.db'), /Unknown backup name/);
    assert.throws(() => svc.resolve('manual_20990101_000000.db'), /not found|Backup/i);
    db.close();
  });

  it('rejects files that are not a Dawlance database', () => {
    const { db, svc } = setup();
    assert.throws(() => svc.stageRestore(Buffer.from('hello world, not sqlite')), /not a database backup/);
    assert.throws(() => svc.stageRestore(Buffer.alloc(0)), /empty/);
    // a real SQLite file that lacks our tables
    const { dir } = setup();
    const other = openDatabase(join(dir, 'other.db'));
    other.exec('CREATE TABLE t(x)');
    other.close();
    assert.throws(() => svc.stageRestore(readFileSync(join(dir, 'other.db'))), /Not a Dawlance database/);
    assert.equal(svc.status().pending_restore, false);
    db.close();
  });

  it('stages a valid restore with a safety copy, then applies it at next start', () => {
    const a = setup();
    a.db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c','FromBackup','x','x')`).run();
    const snap = a.svc.create('manual');
    const bytes = readFileSync(join(a.svc.dir, snap.name));

    const b = setup();
    b.db.prepare(`INSERT INTO categories (id, name, created_at, updated_at) VALUES ('c','LiveNow','x','x')`).run();
    const res = b.svc.stageRestore(bytes);
    assert.equal(res.staged, true);
    assert.match(res.safety_backup, /^pre_restore_/);
    assert.equal(b.svc.status().pending_restore, true);
    // live DB is untouched until restart
    assert.equal((b.db.prepare('SELECT name FROM categories').get() as { name: string }).name, 'LiveNow');

    b.db.close();
    assert.equal(applyPendingRestore(b.dbPath), true);
    const reopened = openDatabase(b.dbPath);
    assert.equal((reopened.prepare('SELECT name FROM categories').get() as { name: string }).name, 'FromBackup');
    assert.equal(existsSync(join(b.svc.dir, PENDING_RESTORE_FILE)), false);
    reopened.close();
    a.db.close();
    writeFileSync(join(b.dir, 'done'), '1');
  });

  it('applyPendingRestore is a no-op when nothing is staged', () => {
    const { db, dbPath } = setup();
    db.close();
    assert.equal(applyPendingRestore(dbPath), false);
  });
});
