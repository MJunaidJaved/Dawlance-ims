import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';
import { SyncScheduler } from './scheduler.js';
import { SyncPusher } from './pusher.js';
import { SyncPuller } from './puller.js';
import { SyncApplier } from './applier.js';
import { AttachmentUploader } from './attachmentUploader.js';

export interface SyncCredentials { siteUrl: string; deviceId: string; deviceToken: string; connectedAt: string }

/** The website serves sync under /api (/api/sync/push ...), the stand-alone cloud server under its root. */
export const apiBase = (siteUrl: string): string => `${siteUrl}/api`;

/** This PC's saved link to the website (local-only table; one row). */
export class SyncCredentialsStore {
  constructor(private readonly db: Db) {}

  get(): SyncCredentials | undefined {
    const r = this.db.prepare('SELECT site_url, device_id, device_token, connected_at FROM sync_credentials WHERE id = 1').get() as
      { site_url: string; device_id: string; device_token: string; connected_at: string } | undefined;
    return r ? { siteUrl: r.site_url, deviceId: r.device_id, deviceToken: r.device_token, connectedAt: r.connected_at } : undefined;
  }

  save(c: SyncCredentials): void {
    this.db.prepare(
      `INSERT INTO sync_credentials (id, site_url, device_id, device_token, connected_at) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET site_url = excluded.site_url, device_id = excluded.device_id, device_token = excluded.device_token, connected_at = excluded.connected_at`,
    ).run(c.siteUrl, c.deviceId, c.deviceToken, c.connectedAt);
  }
}

/** Owns the running sync loop, so it can be started later (after the owner connects this PC) without a restart. */
export class SyncRuntime {
  private scheduler: SyncScheduler | null = null;

  constructor(private readonly db: Db, private readonly logger: Logger, private readonly store: SyncCredentialsStore) {}

  get current(): SyncScheduler | null { return this.scheduler; }

  /** Use an already-built scheduler (the CLOUD_URL / DEVICE_TOKEN environment path). */
  attach(s: SyncScheduler): void {
    this.scheduler?.stop();
    this.scheduler = s;
  }

  /** Starts syncing with the website this PC was connected to. Returns false when it was never connected. */
  startFromCredentials(): boolean {
    const c = this.store.get();
    if (!c) return false;
    this.activate(c);
    return true;
  }

  activate(c: SyncCredentials): void {
    const base = apiBase(c.siteUrl);
    this.attach(new SyncScheduler(
      new SyncPusher(this.db, base, c.deviceToken, this.logger),
      new SyncPuller(this.db, base, c.deviceToken, c.deviceId, this.logger),
      new SyncApplier(this.db, this.logger),
      null, // photos are uploaded by the stand-alone cloud server, not by the website
      this.logger,
      c.deviceId,
    ));
    this.scheduler?.start();
  }

  /** Same as env-configured sync but for the stand-alone cloud server. */
  static buildForCloudServer(db: Db, logger: Logger, cloudUrl: string, token: string, deviceId: string): SyncScheduler {
    return new SyncScheduler(
      new SyncPusher(db, cloudUrl, token, logger), new SyncPuller(db, cloudUrl, token, deviceId, logger),
      new SyncApplier(db, logger), new AttachmentUploader(db, cloudUrl, token, logger), logger, deviceId);
  }
}
