import type { Pool, PoolClient, QueryResultRow } from 'pg';
import type { DbDriver } from './driver.js';

/**
 * Repository SQL is written with SQLite-style `?` placeholders so the same
 * query string works unmodified against `SqliteDriver`. Postgres needs
 * `$1, $2, ...`. This rewrites placeholders outside of single-quoted string
 * literals only, so a literal `?` inside quoted text is left untouched.
 */
export function toPgPlaceholders(sql: string): string {
  let out = '';
  let inString = false;
  let n = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'") inString = !inString;
    if (c === '?' && !inString) {
      n += 1;
      out += `$${n}`;
    } else {
      out += c;
    }
  }
  return out;
}

/** A client-bound query surface — every call inside one transaction must reuse it. */
class PgClientDriver implements DbDriver {
  constructor(private readonly client: PoolClient) {}

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const res = await this.client.query(toPgPlaceholders(sql), params as unknown[]);
    return (res.rows[0] as T | undefined) ?? undefined;
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const res = await this.client.query(toPgPlaceholders(sql), params as unknown[]);
    return res.rows as T[];
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<{ changes: number }> {
    const res = await this.client.query(toPgPlaceholders(sql), params as unknown[]);
    return { changes: res.rowCount ?? 0 };
  }

  // Already inside this transaction's single connection — just run fn on it.
  transaction<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

export class PostgresDriver implements DbDriver {
  constructor(private readonly pool: Pool) {}

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const res = await this.pool.query<QueryResultRow>(toPgPlaceholders(sql), params as unknown[]);
    return (res.rows[0] as T | undefined) ?? undefined;
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const res = await this.pool.query<QueryResultRow>(toPgPlaceholders(sql), params as unknown[]);
    return res.rows as T[];
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<{ changes: number }> {
    const res = await this.pool.query(toPgPlaceholders(sql), params as unknown[]);
    return { changes: res.rowCount ?? 0 };
  }

  async transaction<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const tx = new PgClientDriver(client);
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
