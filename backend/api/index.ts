import 'dotenv/config';
import express, { type Request, type Response } from 'express';

console.log('[BOOT] api/index.ts loaded — v2');

let app: express.Express;
let bootError: Error | null = null;

try {
  console.log('[BOOT] loadConfig...');
  const { loadConfig } = await import('../src/config/index.js');
  const cfg = loadConfig();
  console.log('[BOOT] config loaded', {
    DB_DRIVER: cfg.DB_DRIVER,
    HAS_DATABASE_URL: !!cfg.DATABASE_URL,
    LOG_LEVEL: cfg.LOG_LEVEL,
    JWT_SECRET_SET: cfg.JWT_SECRET !== 'change-me-before-production',
  });

  if (!cfg.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for the web deployment');
  }

  console.log('[BOOT] importing pg...');
  const pg = await import('pg');
  console.log('[BOOT] pg imported');

  const pool = new pg.default.Pool({
    connectionString: cfg.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  console.log('[BOOT] testing pg connection...');
  const testResult = await pool.query('SELECT 1 AS ok');
  console.log('[BOOT] pg connection OK:', testResult.rows[0]);

  console.log('[BOOT] running migrations...');
  const { migratePg } = await import('../src/db/migratePg.js');
  const applied = await migratePg(pool);
  console.log('[BOOT] migrations done, applied:', applied);

  console.log('[BOOT] importing driver + services...');
  const { PostgresDriver } = await import('../src/db/postgresDriver.js');
  const { AsyncUnitOfWork } = await import('../src/db/asyncTransaction.js');
  const { AsyncAuditRepository } = await import('../src/repositories/asyncAudit.repository.js');
  const { AsyncAuditWriter } = await import('../src/services/asyncAudit.writer.js');
  const { AuthUserRepository, AuthRoleRepository, AuthDeviceRepository } = await import('../src/repositories/authLookup.repository.js');
  const { CategoryRepository } = await import('../src/repositories/category.repository.js');
  const { ProductRepository } = await import('../src/repositories/product.repository.js');
  const { AuthService } = await import('../src/services/auth.service.js');
  const { CategoryService } = await import('../src/services/category.service.js');
  const { ProductService } = await import('../src/services/product.service.js');
  const { AuthController } = await import('../src/controllers/auth.controller.js');
  const { CategoryController } = await import('../src/controllers/category.controller.js');
  const { ProductController } = await import('../src/controllers/product.controller.js');
  const { authRoutes } = await import('../src/routes/auth.routes.js');
  const { categoryRoutes } = await import('../src/routes/category.routes.js');
  const { productRoutes } = await import('../src/routes/product.routes.js');
  const { buildAuthMiddleware } = await import('../src/middlewares/auth.js');
  const { PermissionGuard } = await import('../src/middlewares/permission.js');
  const { buildErrorHandler } = await import('../src/middlewares/errorHandler.js');
  const { JsonLogger } = await import('../src/utils/logger.js');
  const { UuidV7Generator } = await import('../src/utils/id.js');
  const { SystemClock } = await import('../src/utils/dates.js');
  const { Pbkdf2Hasher } = await import('../src/utils/password.js');
  console.log('[BOOT] all imports done');

  const logger = new JsonLogger(cfg.LOG_LEVEL);
  const clock = new SystemClock();
  const ids = new UuidV7Generator();
  const passwordHasher = new Pbkdf2Hasher();

  const driver = new PostgresDriver(pool);
  const asyncUow = new AsyncUnitOfWork(driver);
  const asyncAuditRepo = new AsyncAuditRepository(driver);
  const asyncAuditWriter = new AsyncAuditWriter(asyncAuditRepo, ids, clock);

  const authUserRepo = new AuthUserRepository(driver);
  const authRoleRepo = new AuthRoleRepository(driver);
  const authDeviceRepo = new AuthDeviceRepository(driver);
  const categoryRepo = new CategoryRepository(driver);
  const productRepo = new ProductRepository(driver);

  const authService = new AuthService(authUserRepo, authRoleRepo, authDeviceRepo, passwordHasher, clock, cfg.JWT_SECRET);
  const categoryService = new CategoryService(categoryRepo, asyncAuditWriter, asyncUow, ids, clock);
  const productService = new ProductService(productRepo, categoryRepo, asyncAuditWriter, asyncUow, ids, clock);

  const authCtrl = new AuthController(authService);
  const categoryCtrl = new CategoryController(categoryService);
  const productCtrl = new ProductController(productService);
  const guard = new PermissionGuard();
  const authMiddleware = buildAuthMiddleware(authService);

  app = express();

  const allowedOrigins = process.env.CORS_ORIGINS?.split(',') ?? [];
  app.use((req, res, next) => {
    const origin = req.headers.origin ?? '';
    const allowed =
      origin === '' ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      allowedOrigins.includes(origin) ||
      origin.endsWith('.vercel.app');
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin || '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-device-id,x-branch-id');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ data: { status: 'ok', driver: 'postgres', now: clock.nowIso() } });
  });

  app.use('/api/auth', authRoutes(authCtrl));
  app.use('/api', authMiddleware);
  app.use('/api/categories', categoryRoutes(categoryCtrl, guard));
  app.use('/api/products', productRoutes(productCtrl, guard));
  app.use(buildErrorHandler(logger));

  console.log('[BOOT] app ready');
} catch (err) {
  console.error('[BOOT] FATAL:', err);
  bootError = err instanceof Error ? err : new Error(String(err));
  app = express();
}

export default function handler(req: Request, res: Response) {
  if (bootError) {
    res.status(500).json({
      error: 'BOOT_FAILED',
      message: bootError.message,
      stack: bootError.stack,
    });
    return;
  }
  app(req, res);
}
