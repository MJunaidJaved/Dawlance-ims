import Database from 'better-sqlite3';
import type { Db } from '../db/connection.js';

const REQUIRED_TABLES = ['sales', 'sale_items', 'payments', 'products', 'customers', 'users', 'stock_movements'];

/** SQLite-only snapshot helpers. The SQL for taking and checking a backup lives here. */
export class BackupRepository {
  constructor(private readonly db: Db) {}

  /** Consistent point-in-time copy, safe while the app is writing (WAL aware). */
  snapshotTo(destPath: string): void {
    this.db.prepare('VACUUM INTO ?').run(destPath);
  }

  /** Opens a candidate file read-only and checks it looks like one of our databases. */
  inspect(filePath: string): { ok: true; sales: number } | { ok: false; reason: string } {
    let other: InstanceType<typeof Database> | null = null;
    try {
      other = new Database(filePath, { readonly: true, fileMustExist: true });
      const names = new Set(
        (other.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>).map(r => r.name),
      );
      const missing = REQUIRED_TABLES.filter(t => !names.has(t));
      if (missing.length > 0) return { ok: false, reason: `Not a Dawlance database (missing: ${missing.join(', ')})` };
      const integrity = other.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') return { ok: false, reason: 'The file failed the database integrity check' };
      const sales = (other.prepare('SELECT COUNT(*) AS c FROM sales').get() as { c: number }).c;
      return { ok: true, sales };
    } catch (err) {
      return { ok: false, reason: `Could not read the file as a database: ${(err as Error).message}` };
    } finally {
      other?.close();
    }
  }
}
