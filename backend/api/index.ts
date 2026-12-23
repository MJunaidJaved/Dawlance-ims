import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import pg from 'pg';
import { loadConfig } from '../src/config/index.js';
import { migratePg } from '../src/db/migratePg.js';
import { PostgresDriver } from '../src/db/postgresDriver.js';
import { AsyncUnitOfWork } from '../src/db/asyncTransaction.js';
import { AsyncAuditRepository } from '../src/repositories/asyncAudit.repository.js';
import { AsyncAuditWriter } from '../src/services/asyncAudit.writer.js';
import { AuthUserRepository, AuthRoleRepository, AuthDeviceRepository } from '../src/repositories/authLookup.repository.js';
import { CategoryRepository } from '../src/repositories/category.repository.js';
import { ProductRepository } from '../src/repositories/product.repository.js';
import { AuthService } from '../src/services/auth.service.js';
import { CategoryService } from '../src/services/category.service.js';
import { ProductService } from '../src/services/product.service.js';
import { AuthController } from '../src/controllers/auth.controller.js';
import { CategoryController } from '../src/controllers/category.controller.js';
import { ProductController } from '../src/controllers/product.controller.js';
import { authRoutes } from '../src/routes/auth.routes.js';
import { categoryRoutes } from '../src/routes/category.routes.js';
import { productRoutes } from '../src/routes/product.routes.js';
import { buildAuthMiddleware } from '../src/middlewares/auth.js';
import { PermissionGuard } from '../src/middlewares/permission.js';
import { buildErrorHandler } from '../src/middlewares/errorHandler.js';
import { JsonLogger } from '../src/utils/logger.js';
import { UuidV7Generator } from '../src/utils/id.js';
import { SystemClock } from '../src/utils/dates.js';
import { Pbkdf2Hasher } from '../src/utils/password.js';

const cfg = loadConfig();
const logger = new JsonLogger(cfg.LOG_LEVEL);

if (!cfg.DATABASE_URL) {
  throw new Error('DATABASE_URL is required for the web deployment');
}

const pool = new pg.Pool({
  connectionString: cfg.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

const driver = new PostgresDriver(pool);
const clock = new SystemClock();
const ids = new UuidV7Generator();
const passwordHasher = new Pbkdf2Hasher();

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

const app = express();

// CORS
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

// Health (unauthenticated)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ data: { status: 'ok', driver: 'postgres', now: clock.nowIso() } });
});

// Auth routes (unauthenticated)
app.use('/api/auth', authRoutes(authCtrl));

// Protected routes
app.use('/api', authMiddleware);
app.use('/api/categories', categoryRoutes(categoryCtrl, guard));
app.use('/api/products', productRoutes(productCtrl, guard));

app.use(buildErrorHandler(logger));

// Run migrations once on cold start, then export the app.
// Wrapped in a promise (no top-level await) for @vercel/node compatibility.
let migrated = false;
const ready = migratePg(pool).then(() => { migrated = true; }).catch((err) => {
  logger.error('pg_migration_failed', { message: (err as Error).message });
});

export default async function handler(req: Request, res: Response) {
  if (!migrated) await ready;
  app(req, res);
}
