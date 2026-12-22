import type { DbDriver } from './driver.js';

/**
 * Driver-agnostic counterpart of `UnitOfWork` (transaction.ts), for the
 * dual-driver (SQLite + Postgres) pilot slice only. The original
 * `UnitOfWork` stays untouched and keeps serving every other service —
 * it relies on `better-sqlite3`'s native synchronous `.transaction()`,
 * which cannot accept an `async` callback. This version delegates to
 * `DbDriver.transaction()`, which both `SqliteDriver` and `PostgresDriver`
 * implement safely (see sqliteDriver.ts / postgresDriver.ts).
 */
export class AsyncUnitOfWork {
  constructor(private readonly driver: DbDriver) {}

  run<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T> {
    return this.driver.transaction(fn);
  }
}
