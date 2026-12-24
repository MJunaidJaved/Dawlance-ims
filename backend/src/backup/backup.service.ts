import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BackupRepository } from '../repositories/backup.repository.js';
import type { Clock } from '../utils/dates.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/AppError.js';

export interface BackupInfo {
  readonly name: string;
  readonly kind: 'auto' | 'manual' | 'safety';
  readonly size_bytes: number;
  readonly created_at: string;
}

export interface BackupStatus {
  readonly supported: true;
  readonly backups: BackupInfo[];
  readonly last_backup_at: string | null;
  readonly pending_restore: boolean;
  readonly retention: number;
}

const SQLITE_MAGIC = 'SQLite format 3\u0000';
const NAME_RE = /^(auto|manual|pre_restore)_\d{8}_\d{6}\.db$/;
const MAX_RESTORE_BYTES = 500 * 1024 * 1024;
export const PENDING_RESTORE_FILE = 'pending_restore.db';
/** How many automatic backups to keep. Manual and pre-restore copies are never pruned. */
export const AUTO_BACKUP_RETENTION = 7;

function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function stampOf(name: string): string {
  return /\d{8}_\d{6}/.exec(name)?.[0] ?? '';
}

function kindOf(name: string): BackupInfo['kind'] {
  return name.startsWith('auto_') ? 'auto' : name.startsWith('manual_') ? 'manual' : 'safety';
}

/**
 * Local database backups for the branch PC. A restore is only *staged* here; the swap happens
 * at the next start (see `applyPendingRestore`) because replacing the file under an open
 * connection would corrupt it.
 */
export class BackupService {
  readonly dir: string;

  constructor(
    private readonly repo: BackupRepository,
    dbPath: string,
    private readonly clock: Clock,
  ) {
    this.dir = join(dirname(dbPath), 'backups');
    mkdirSync(this.dir, { recursive: true });
  }

  status(): BackupStatus {
    const backups = this.list();
    return {
      supported: true,
      backups,
      last_backup_at: backups[0]?.created_at ?? null,
      pending_restore: existsSync(join(this.dir, PENDING_RESTORE_FILE)),
      retention: AUTO_BACKUP_RETENTION,
    };
  }

  list(): BackupInfo[] {
    return readdirSync(this.dir)
      .filter(n => NAME_RE.test(n))
      .map(name => {
        const st = statSync(join(this.dir, name));
        return { name, kind: kindOf(name), size_bytes: st.size, created_at: st.mtime.toISOString() };
      })
      .sort((a, b) => (stampOf(a.name) < stampOf(b.name) ? 1 : -1));
  }

  create(kind: 'auto' | 'manual'): BackupInfo {
    const name = `${kind}_${stamp(this.clock.nowMs())}.db`;
    const dest = join(this.dir, name);
    if (existsSync(dest)) throw new ConflictError('BACKUP_EXISTS', 'A backup was already taken this second');
    this.repo.snapshotTo(dest);
    if (kind === 'auto') this.prune();
    const st = statSync(dest);
    return { name, kind, size_bytes: st.size, created_at: st.mtime.toISOString() };
  }

  /** Automatic backup only if none was taken in the last `everyHours`. */
  createIfDue(everyHours: number): BackupInfo | null {
    const newest = this.list().find(b => b.kind === 'auto');
    if (newest && this.clock.nowMs() - Date.parse(newest.created_at) < everyHours * 3_600_000) return null;
    return this.create('auto');
  }

  private prune(): void {
    const autos = this.list().filter(b => b.kind === 'auto');
    for (const old of autos.slice(AUTO_BACKUP_RETENTION)) unlinkSync(join(this.dir, old.name));
  }

  /** Absolute path of a named backup; the name is validated so it can never escape the folder. */
  resolve(name: string): string {
    if (!NAME_RE.test(name)) throw new ValidationError('INVALID_BACKUP_NAME', 'Unknown backup name');
    const p = join(this.dir, name);
    if (!existsSync(p)) throw new NotFoundError('Backup', name);
    return p;
  }

  /** Validate an uploaded database and stage it to replace the live one on the next start. */
  stageRestore(bytes: Buffer): { staged: true; sales: number; safety_backup: string } {
    if (bytes.length === 0 || bytes.length > MAX_RESTORE_BYTES) {
      throw new ValidationError('INVALID_BACKUP_FILE', 'The file is empty or larger than 500 MB');
    }
    if (bytes.subarray(0, 16).toString('latin1') !== SQLITE_MAGIC) {
      throw new ValidationError('INVALID_BACKUP_FILE', 'This is not a database backup file');
    }
    const tmp = join(this.dir, `incoming_${this.clock.nowMs()}.tmp`);
    writeFileSync(tmp, bytes);
    try {
      const check = this.repo.inspect(tmp);
      if (!check.ok) throw new ValidationError('INVALID_BACKUP_FILE', check.reason);
      const safety = `pre_restore_${stamp(this.clock.nowMs())}.db`;
      this.repo.snapshotTo(join(this.dir, safety));
      renameSync(tmp, join(this.dir, PENDING_RESTORE_FILE));
      return { staged: true, sales: check.sales, safety_backup: safety };
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp);
    }
  }

  cancelRestore(): void {
    const p = join(this.dir, PENDING_RESTORE_FILE);
    if (existsSync(p)) unlinkSync(p);
  }
}

/**
 * Call once at startup BEFORE the database is opened. If a restore was staged, swap it in
 * (keeping the replaced file next to it) and return true.
 */
export function applyPendingRestore(dbPath: string): boolean {
  const dir = join(dirname(dbPath), 'backups');
  const pending = join(dir, PENDING_RESTORE_FILE);
  if (!existsSync(pending) || !existsSync(dbPath)) return false;
  const replaced = `${dbPath}.replaced_${Date.now()}`;
  renameSync(dbPath, replaced);
  for (const ext of ['-wal', '-shm']) {
    if (existsSync(dbPath + ext)) unlinkSync(dbPath + ext);
  }
  try {
    renameSync(pending, dbPath);
  } catch (err) {
    copyFileSync(replaced, dbPath); // put the original back; never leave the shop without a database
    throw err;
  }
  return true;
}
