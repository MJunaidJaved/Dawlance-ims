import express from 'express';
import type { PgPool } from './db/pool.js';
import type { CloudConfig } from './config/index.js';
import type { Logger } from './utils/logger.js';
import { DeviceRepository } from './repositories/device.repository.js';
import { UpstashInvalidator, noInvalidator } from './cache/webCache.js';
import { SyncRepository } from './repositories/sync.repository.js';
import { ConflictRepository } from './repositories/conflict.repository.js';
import { DeviceService } from './services/device.service.js';
import { PushService } from './services/push.service.js';
import { PullService } from './services/pull.service.js';
import { ConflictService } from './services/conflict.service.js';
import { UploadService } from './services/upload.service.js';
import { DeviceController } from './controllers/device.controller.js';
import { SyncController } from './controllers/sync.controller.js';
import { UploadController } from './controllers/upload.controller.js';
import { buildDeviceAuth } from './middlewares/deviceAuth.js';
import { buildErrorHandler } from './middlewares/errorHandler.js';
import { rateLimit } from './middlewares/rateLimit.js';
import { buildCloudRoutes } from './routes/index.js';

export function createCloudApp(pool: PgPool, config: CloudConfig, logger: Logger) {
  const deviceRepo = new DeviceRepository(pool);
  const syncRepo = new SyncRepository(pool);
  const conflictRepo = new ConflictRepository(pool);

  const deviceService = new DeviceService(deviceRepo);
  const conflictService = new ConflictService(pool, conflictRepo);
  const webCache = config.cacheEnabled && config.upstashUrl && config.upstashToken
    ? new UpstashInvalidator(config.upstashUrl, config.upstashToken, async () => {
        const r = await pool.query(`SELECT id FROM branches WHERE is_active = 1 ORDER BY created_at LIMIT 1`);
        return (r.rows[0] as { id: string } | undefined)?.id;
      })
    : noInvalidator;
  const pushService = new PushService(pool, syncRepo, conflictService, logger, webCache);
  const pullService = new PullService(syncRepo);
  const uploadService = new UploadService(pool, config, logger);

  const deviceCtrl = new DeviceController(deviceService);
  const syncCtrl = new SyncController(pushService, pullService);
  const uploadCtrl = new UploadController(uploadService);
  const deviceAuth = buildDeviceAuth(deviceService);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(rateLimit(100, 60_000));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const apiRoutes = buildCloudRoutes({ deviceCtrl, syncCtrl, uploadCtrl, deviceAuth });
  app.use('/api', apiRoutes);

  app.use(buildErrorHandler(logger));

  return { app, deviceService, pushService };
}
