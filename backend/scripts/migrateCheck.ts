import { existsSync, unlinkSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

const dir = mkdtempSync(join(tmpdir(), 'dawlance-gate-'));
const dbPath = join(dir, 'fresh.sqlite');

try {
  console.log(`Opening fresh SQLite file: ${dbPath}`);
  const db = openDatabase(dbPath);

  const applied = runMigrations(db);
  console.log(`Applied migrations: ${applied.length ? applied.join(', ') : '(none)'}`);

  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name != 'schema_migrations'
       ORDER BY name`,
    )
    .all() as Array<{ name: string }>;

  const views = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'view'
         AND name NOT LIKE 'sqlite_%'
       ORDER BY name`,
    )
    .all() as Array<{ name: string }>;

  console.log(`\nTables (${tables.length}):`);
  for (const t of tables) console.log(`  - ${t.name}`);

  console.log(`\nViews (${views.length}):`);
  for (const v of views) console.log(`  - ${v.name}`);

  console.log(`\nResult:`);
  console.log(`  tables count = ${tables.length}  (expected 43)  ${tables.length === 43 ? 'OK' : 'MISMATCH'}`);
  console.log(`  views  count = ${views.length}   (expected 6)   ${views.length === 6 ? 'OK' : 'MISMATCH'}`);

  db.close();
  if (tables.length !== 43 || views.length !== 6) {
    process.exitCode = 1;
  }
} finally {
  if (existsSync(dbPath)) unlinkSync(dbPath);
  rmSync(dir, { recursive: true, force: true });
}
