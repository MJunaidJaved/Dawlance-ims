import pg from 'pg';

export type PgPool = pg.Pool;

/**
 * Runtime pool — connects through Supabase's transaction connection pooler
 * (port 6543). Supabase's pooler does not support prepared statements, so
 * we disable them here. Use this for all application queries.
 */
export function createPool(databasePoolUrl: string): PgPool {
  const pool = new pg.Pool({
    connectionString: databasePoolUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Supabase transaction pooler does not support prepared statements
    allowExitOnIdle: true,
  });
  // A connection the pooler drops while idle emits 'error'; with no listener Node treats it as fatal and the server dies.
  pool.on('error', (e: Error) => console.error('[POOL] idle connection error:', e.message));
  return pool;
}

/**
 * Migration pool — connects directly to Postgres (port 5432).
 * Prepared statements and long-lived connections are fine here.
 * Keep max low — migrations run serially.
 */
export function createMigrationPool(databaseUrl: string): PgPool {
  return new pg.Pool({
    connectionString: databaseUrl,
    max: 2,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
  });
}
