import 'dotenv/config';
import { loadConfig } from './config/index.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';
import { JsonLogger } from './utils/logger.js';
import { seedCatalog } from './data/seed-catalog.js';
import { seedFirstRun } from './data/seed-first-run.js';
import { BackupRepository } from './repositories/backup.repository.js';
import { BackupService, applyPendingRestore } from './backup/backup.service.js';
import { SystemClock } from './utils/dates.js';
import { SyncScheduler } from './sync/scheduler.js';
import { SyncPusher } from './sync/pusher.js';
import { SyncPuller } from './sync/puller.js';
import { SyncApplier } from './sync/applier.js';
import { installSyncTriggers } from './sync/triggers.js';
import { AttachmentUploader } from './sync/attachmentUploader.js';

function main(): void {
  const cfg = loadConfig();
  const logger = new JsonLogger(cfg.LOG_LEVEL);

  // A restore staged from the Backup screen is applied here, before the database is opened.
  try {
    if (applyPendingRestore(cfg.DB_PATH)) logger.info('backup_restored', {});
  } catch (err) {
    logger.error('backup_restore_failed', { reason: (err as Error).message });
  }

  const db = openDatabase(cfg.DB_PATH);
  const applied = runMigrations(db);
  if (applied.length > 0) {
    logger.info('migrations_applied', { files: applied });
  }
  // Queue every write for the cloud automatically (same transaction as the write itself).
  logger.info('sync_triggers_installed', { tables: installSyncTriggers(db) });

  // Auto-seed first-run setup (branch, device, role, admin user)
  try {
    const fr = seedFirstRun(db);
    if (!fr.skipped) {
      logger.info('first_run_seeded', { branchId: fr.branchId, deviceId: fr.deviceId });
      logger.info('first_run_credentials', { username: 'admin', password: 'admin123', deviceId: fr.deviceId });
    }
  } catch (err) {
    logger.warn('first_run_seed_skipped', { reason: (err as Error).message });
  }

  // Auto-seed catalog on first run (products table empty)
  try {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c;
    if (count === 0) {
      logger.info('catalog_seed_start', {});
      const result = seedCatalog(db);
      logger.info('catalog_seed_done', result as unknown as Record<string, unknown>);
    }
  } catch (err) {
    logger.warn('catalog_seed_skipped', { reason: (err as Error).message });
  }

  const backupService = new BackupService(new BackupRepository(db), cfg.DB_PATH, new SystemClock());
  // Cloud sync runs only when this PC has been given a cloud address and device token.
  let syncScheduler: SyncScheduler | undefined;
  if (cfg.CLOUD_URL && cfg.DEVICE_TOKEN) {
    const dev = db.prepare(`SELECT id FROM devices WHERE status = 'active' ORDER BY created_at LIMIT 1`).get() as { id: string } | undefined;
    if (dev) {
      syncScheduler = new SyncScheduler(
        new SyncPusher(db, cfg.CLOUD_URL, cfg.DEVICE_TOKEN, logger),
        new SyncPuller(db, cfg.CLOUD_URL, cfg.DEVICE_TOKEN, dev.id, logger),
        new SyncApplier(db, logger),
        new AttachmentUploader(db, cfg.CLOUD_URL, cfg.DEVICE_TOKEN, logger),
        logger,
        dev.id,
      );
    } else {
      logger.warn('sync_disabled', { reason: 'no active device registered on this PC' });
    }
  }

  const { app } = createApp({ db, logger, backupService, syncScheduler });
  syncScheduler?.start();

  // Daily automatic backup (kept: last 7). Checked hourly so a PC that is off at night still gets one.
  const runAutoBackup = (): void => {
    try {
      const made = backupService.createIfDue(24);
      if (made) logger.info('auto_backup_created', { name: made.name, bytes: made.size_bytes });
    } catch (err) {
      logger.warn('auto_backup_failed', { reason: (err as Error).message });
    }
  };
  setTimeout(runAutoBackup, 15_000).unref();
  setInterval(runAutoBackup, 3_600_000).unref();

  const server = app.listen(cfg.PORT, cfg.HOST, () => {
    logger.info('server_listening', { host: cfg.HOST, port: cfg.PORT });
  });

  const shutdown = (signal: string): void => {
    logger.info('server_shutdown', { signal });
    syncScheduler?.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  if (process.send) {
    process.on('message', (msg: unknown) => {
      if ((msg as { type?: string })?.type === 'shutdown') shutdown('IPC');
    });
  }
}

main();
