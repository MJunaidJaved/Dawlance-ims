/**
 * Portable query surface implemented once for SQLite (desktop) and once for
 * Postgres (web) — see sqliteDriver.ts / postgresDriver.ts. Repositories and
 * services written against this interface run unmodified on either engine;
 * only `driver.factory.ts` decides which implementation gets built.
 */
export interface DbDriver {
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  run(sql: string, params?: readonly unknown[]): Promise<{ changes: number }>;
  /**
   * Runs `fn` inside a single atomic transaction and commits on success,
   * rolling back on any thrown error. `fn` receives a transaction-scoped
   * driver — repositories must use that instance (not the outer one) for
   * every query made while the transaction is open.
   */
  transaction<T>(fn: (tx: DbDriver) => Promise<T>): Promise<T>;
}
