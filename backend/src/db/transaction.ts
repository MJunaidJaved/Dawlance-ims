import type { Db } from './connection.js';

export class UnitOfWork {
  constructor(private readonly db: Db) {}

  run<T>(fn: () => T): T {
    if (this.db.inTransaction) return fn();
    return this.db.transaction(fn)();
  }
}
