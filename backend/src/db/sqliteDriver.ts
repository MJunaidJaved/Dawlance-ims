import type { Statement } from 'better-sqlite3';
import type { Db } from './connection.js';
import type { DbDriver } from './driver.js';

/**
 * Wraps `better-sqlite3`. Every query is still a plain synchronous call —
 * wrapping it in `Promise.resolve(...)` costs nothing and never yields the
 * event loop mid-operation, so this stays as safe as the old synchronous
 * repository code while exposing the same async surface Postgres needs.
 *
 * `.transaction()` issues BEGIN/COMMIT/ROLLBACK by hand instead of
 * `better-sqlite3`'s native `.transaction()` helper, because that helper
 * requires a fully synchronous callback and cannot be given an `async` one.
 * Manual BEGIN/COMMIT is safe here for the same reason the wrapping above
 * is: nothing inside ever performs real I/O, so no other request can
 * interleave between awaits.
 */
export class SqliteDriver implements DbDriver {
  private readonly cache = new Map<string, Statement>();

  constructor(private readonly db: Db) {}

  private stmt(sql: string): Statement {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    return Promise.resolve(this.stmt(sql).get(...params) as T | undefined);
  }

  all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    return Promise.resolve(this.stmt(sql).all(...params) as T[]);
  }

  run(sql: string, params: readonly unknown[] = []): Promise<{ changes: number }> {
    const info = this.stmt(sql).run(...params);
    return Promise.resolve({ changes: info.changes });
  }

  async transaction<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T> {
    if (this.db.inTransaction) return fn(this);

    this.db.exec('BEGIN');
    try {
      const result = await fn(this);
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}
