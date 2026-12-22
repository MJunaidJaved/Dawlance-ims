import 'dotenv/config';
import pg from 'pg';
import { loadConfig } from '../src/config/index.js';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { migratePg } from '../src/db/migratePg.js';
import { PostgresDriver } from '../src/db/postgresDriver.js';
import type { DbDriver } from '../src/db/driver.js';
import { createApp } from '../src/app.js';
import { JsonLogger } from '../src/utils/logger.js';
import { seedCatalog } from '../src/data/seed-catalog.js';
import { seedFirstRun } from '../src/data/seed-first-run.js';

const cfg = loadConfig();
const logger = new JsonLogger(cfg.LOG_LEVEL);

// Every repository the pilot hasn't converted yet (sales, payments,
// installments, ...) still binds to a real SQLite handle — see AppDeps.driver
// in src/app.ts. On the website deploy that's a throwaway /tmp file; those
// modules are inert there until Phase 2 converts them to the same DbDriver
// the pilot slice (auth, categories, products) already uses.
const db = openDatabase(cfg.DB_PATH);
runMigrations(db);

let driver: DbDriver | undefined;

if (cfg.DB_DRIVER === 'postgres') {
  if (!cfg.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
  }
  const pool = new pg.Pool({
    connectionString: cfg.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  await migratePg(pool);
  driver = new PostgresDriver(pool);
} else {
  // Desktop/local-sqlite path: seed first-run + catalog once.
  try { seedFirstRun(db); } catch { /* already seeded */ }
  try {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c;
    if (count === 0) seedCatalog(db);
  } catch { /* catalog seed skipped */ }
}

const { app } = createApp({ db, logger, driver });

export default app;
