import type { Statement } from 'better-sqlite3';
import type { Db } from '../db/connection.js';

export abstract class BaseRepository<TRow> {
  private readonly cache = new Map<string, Statement>();
  protected abstract readonly table: string;

  constructor(protected readonly db: Db) {}

  protected stmt(sql: string): Statement {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  findById(id: string): TRow | undefined {
    return this.stmt(`SELECT * FROM ${this.table} WHERE id = ?`).get(id) as
      | TRow
      | undefined;
  }

  findByIds(ids: string[]): TRow[] {
    if (ids.length === 0) return [];
    const out: TRow[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = this.stmt(
        `SELECT * FROM ${this.table} WHERE id IN (${placeholders})`,
      ).all(...chunk) as TRow[];
      out.push(...rows);
    }
    return out;
  }
}
