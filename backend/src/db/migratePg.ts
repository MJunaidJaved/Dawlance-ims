import 'dotenv/config';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../config/index.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations-pg');

/**
 * Applies backend/src/db/migrations-pg/*.sql (a byte-for-byte copy of the
 * SQLite schema — it was already written to be portable) against the
 * Supabase Postgres database used by the website deploy. Run once per
 * environment: `npm run migrate:pg` (reads DATABASE_URL from .env).
 */
export async function migratePg(pool: pg.Pool, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const applied = new Set(
    (await pool.query('SELECT version FROM schema_migrations')).rows.map(
      (r: { version: string }) => r.version,
    ),
  );

  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const newlyApplied: string[] = [];

  for (const file of files) {
    const version = file.replace('.sql', '');
    if (applied.has(version)) continue;

    const sql = readFileSync(join(dir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
      await client.query('COMMIT');
      newlyApplied.push(version);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run the Postgres migrations');
  }
  const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 2 });
  try {
    const applied = await migratePg(pool);
    if (applied.length === 0) {
      console.log('No pending migrations — schema already up to date.');
    } else {
      console.log(`Applied: ${applied.join(', ')}`);
    }
  } finally {
    await pool.end();
  }
}

// Only run when invoked directly (`npm run migrate:pg`), not when imported by tests.
if (process.argv[1] && import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`) {
  main().catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
