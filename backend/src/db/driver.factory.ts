import pg from 'pg';
import type { BackendConfig } from '../config/index.js';
import type { Db } from './connection.js';
import type { DbDriver } from './driver.js';
import { SqliteDriver } from './sqliteDriver.js';
import { PostgresDriver } from './postgresDriver.js';

/**
 * Picks the storage engine for the pilot (auth, categories, products) slice.
 * `db` is the already-open SQLite handle `server.ts` builds for every other
 * (unconverted) repository — reused here so desktop keeps a single
 * connection, not two.
 */
export function createDriver(cfg: BackendConfig, db: Db): DbDriver {
  if (cfg.DB_DRIVER === 'sqlite') {
    return new SqliteDriver(db);
  }

  if (!cfg.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
  }
  const pool = new pg.Pool({
    connectionString: cfg.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  return new PostgresDriver(pool);
}
