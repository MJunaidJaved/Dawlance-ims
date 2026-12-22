import type { DbDriver } from '../db/driver.js';

/**
 * Dual-driver counterpart of `BaseRepository` (base.repository.ts), used
 * only by the pilot slice (auth lookups, categories, products). The
 * original stays untouched for every other repository, which is still
 * SQLite-only and keyed to a raw `better-sqlite3` handle.
 *
 * Every query method takes an optional trailing `driver` so a repository
 * can be used both for one-off reads (default: the repo's own driver) and
 * for a write made inside `AsyncUnitOfWork.run((tx) => ...)` — pass that
 * `tx` through explicitly so the write lands on the same connection the
 * transaction opened (critical for Postgres, a no-op for SQLite's single
 * connection).
 */
export abstract class AsyncBaseRepository<TRow> {
  protected abstract readonly table: string;

  constructor(protected readonly driver: DbDriver) {}

  findById(id: string, driver: DbDriver = this.driver): Promise<TRow | undefined> {
    return driver.get<TRow>(`SELECT * FROM ${this.table} WHERE id = ?`, [id]);
  }

  async findByIds(ids: readonly string[], driver: DbDriver = this.driver): Promise<TRow[]> {
    if (ids.length === 0) return [];
    const out: TRow[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = await driver.all<TRow>(`SELECT * FROM ${this.table} WHERE id IN (${placeholders})`, chunk);
      out.push(...rows);
    }
    return out;
  }
}
