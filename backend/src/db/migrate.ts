import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './connection.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));
const FILE_NAME_RE = /^(\d{3,})_[^.]+\.sql$/;

export interface MigrationRecord {
  readonly version: string;
  readonly appliedAt: string;
}

export function listMigrationFiles(dir: string = MIGRATIONS_DIR): string[] {
  const names = readdirSync(dir);
  return names
    .filter(n => FILE_NAME_RE.test(n))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function ensureMigrationsTable(db: Db): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (' +
      'version TEXT PRIMARY KEY, ' +
      'applied_at TEXT NOT NULL)',
  );
}

function appliedVersions(db: Db): Set<string> {
  const rows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: string }>;
  return new Set(rows.map(r => r.version));
}

export function runMigrations(
  db: Db,
  dir: string = MIGRATIONS_DIR,
  now: () => string = () => new Date().toISOString(),
): string[] {
  ensureMigrationsTable(db);
  const already = appliedVersions(db);
  const files = listMigrationFiles(dir);
  const pending = files.filter(f => {
    const m = FILE_NAME_RE.exec(f);
    return m && !already.has(m[1]!);
  });
  if (pending.length === 0) return [];

  const apply = db.transaction((names: string[]) => {
    const insert = db.prepare(
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
    );
    for (const name of names) {
      const m = FILE_NAME_RE.exec(name)!;
      const version = m[1]!;
      const sql = readFileSync(join(dir, name), 'utf8');
      db.exec(sql);
      insert.run(version, now());
    }
  });
  apply(pending);
  return pending;
}
