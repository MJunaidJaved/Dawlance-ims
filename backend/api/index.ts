import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

console.log('[BOOT] api/index.ts loaded — v3');

let app: express.Express;
let bootError: Error | null = null;

function base64urlDecode(str: string): Buffer {
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

try {
  const { loadConfig } = await import('../src/config/index.js');
  const cfg = loadConfig();
  console.log('[BOOT] config loaded', {
    HAS_DATABASE_URL: !!cfg.DATABASE_URL,
    HAS_JWT_SECRET: !!cfg.JWT_SECRET && cfg.JWT_SECRET !== 'change-me-before-production',
  });

  if (!cfg.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for the web deployment');
  }

  const supabaseJwtSecret = process.env.SUPABASE_JWT_SECRET;
  if (!supabaseJwtSecret) {
    throw new Error('SUPABASE_JWT_SECRET is required for the web deployment');
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required for the web deployment');
  }

  const pg = await import('pg');
  const pool = new pg.default.Pool({
    connectionString: cfg.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  console.log('[BOOT] testing pg connection...');
  await pool.query('SELECT 1 AS ok');
  console.log('[BOOT] pg connection OK');

  console.log('[BOOT] running migrations...');
  const { migratePg } = await import('../src/db/migratePg.js');
  await migratePg(pool);
  console.log('[BOOT] migrations done');

  const { PostgresDriver } = await import('../src/db/postgresDriver.js');
  const { AsyncUnitOfWork } = await import('../src/db/asyncTransaction.js');
  const { AsyncAuditRepository } = await import('../src/repositories/asyncAudit.repository.js');
  const { AsyncAuditWriter } = await import('../src/services/asyncAudit.writer.js');
  const { CategoryRepository } = await import('../src/repositories/category.repository.js');
  const { ProductRepository } = await import('../src/repositories/product.repository.js');
  const { CategoryService } = await import('../src/services/category.service.js');
  const { ProductService } = await import('../src/services/product.service.js');
  const { CategoryController } = await import('../src/controllers/category.controller.js');
  const { ProductController } = await import('../src/controllers/product.controller.js');
  const { categoryRoutes } = await import('../src/routes/category.routes.js');
  const { productRoutes } = await import('../src/routes/product.routes.js');
  const { PermissionGuard } = await import('../src/middlewares/permission.js');
  const { buildErrorHandler } = await import('../src/middlewares/errorHandler.js');
  const { JsonLogger } = await import('../src/utils/logger.js');
  const { UuidV7Generator } = await import('../src/utils/id.js');
  const { SystemClock } = await import('../src/utils/dates.js');
  console.log('[BOOT] imports done');

  const logger = new JsonLogger(cfg.LOG_LEVEL);
  const clock = new SystemClock();
  const ids = new UuidV7Generator();

  const driver = new PostgresDriver(pool);
  const asyncUow = new AsyncUnitOfWork(driver);
  const asyncAuditRepo = new AsyncAuditRepository(driver);
  const asyncAuditWriter = new AsyncAuditWriter(asyncAuditRepo, ids, clock);
  const categoryRepo = new CategoryRepository(driver);
  const productRepo = new ProductRepository(driver);

  const categoryService = new CategoryService(categoryRepo, asyncAuditWriter, asyncUow, ids, clock);
  const productService = new ProductService(productRepo, categoryRepo, asyncAuditWriter, asyncUow, ids, clock);

  const categoryCtrl = new CategoryController(categoryService);
  const productCtrl = new ProductController(productService);
  const guard = new PermissionGuard();

  // All permissions — any authenticated Supabase user is a full admin
  const ALL_PERMISSIONS = [
    'user.manage', 'role.manage', 'branch.manage', 'device.manage', 'device.revoke',
    'setting.read', 'setting.write', 'category.manage', 'product.manage',
    'supplier.manage', 'purchase.create', 'purchase.read', 'inventory.read',
    'inventory.adjust', 'transfer.create', 'transfer.receive', 'customer.create',
    'customer.read', 'customer.update', 'guarantor.manage', 'plan_template.manage',
    'sale.create', 'sale.read', 'sale_return.create', 'installment.read',
    'installment.restructure', 'payment.create', 'payment.read', 'payment.verify',
    'adjustment.create', 'reversal.create', 'repossession.create',
    'closing.create', 'closing.reopen', 'import.run', 'report.read',
  ] as const;

  // Supabase JWT auth middleware — verifies token with HMAC-SHA256
  function supabaseAuth(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    console.log('[AUTH] header present:', !!authHeader, 'starts with Bearer:', authHeader?.startsWith('Bearer '));
    const token = authHeader?.replace('Bearer ', '');
    if (!token) {
      console.log('[AUTH] FAIL: no token');
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token required' } });
      return;
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      console.log('[AUTH] FAIL: token has', parts.length, 'parts');
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token' } });
      return;
    }

    const [header, payload, signature] = parts;
    const secretBytes = Buffer.from(supabaseJwtSecret!, 'base64');
    console.log('[AUTH] secret bytes length:', secretBytes.length);
    const expected = createHmac('sha256', secretBytes)
      .update(`${header}.${payload}`)
      .digest();
    const actual = base64urlDecode(signature!);
    const sigMatch = expected.length === actual.length && timingSafeEqual(expected, actual);
    console.log('[AUTH] sig expected len:', expected.length, 'actual len:', actual.length, 'match:', sigMatch);

    if (!sigMatch) {
      console.log('[AUTH] FAIL: signature mismatch');
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token signature' } });
      return;
    }

    const claims = JSON.parse(base64urlDecode(payload!).toString()) as {
      sub?: string;
      email?: string;
      exp?: number;
      role?: string;
    };

    console.log('[AUTH] claims sub:', claims.sub, 'exp:', claims.exp, 'now:', Math.floor(Date.now() / 1000));
    if (claims.exp && claims.exp * 1000 < Date.now()) {
      console.log('[AUTH] FAIL: expired');
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token expired' } });
      return;
    }

    req.actor = {
      userId: claims.sub ?? 'unknown',
      deviceId: 'web',
      branchId: 'web',
      roleId: 'owner',
      permissions: ALL_PERMISSIONS,
      isOwner: true,
    };

    next();
  }

  app = express();

  const allowedOrigins = (process.env.CORS_ORIGINS?.split(',') ?? []).concat([
    'https://dawlance-ims-fin8.vercel.app',
  ]);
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

  // Login — proxies to Supabase Auth so frontend never sees Supabase keys
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Email and password required' } });
        return;
      }

      const sbRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': supabaseAnonKey!,
        },
        body: JSON.stringify({ email, password }),
      });

      const sbJson = await sbRes.json() as {
        access_token?: string;
        user?: { id: string; email: string };
        error?: string;
        error_description?: string;
        msg?: string;
      };

      if (!sbRes.ok || !sbJson.access_token) {
        res.status(401).json({
          error: {
            code: 'AUTH_FAILED',
            message: sbJson.error_description ?? sbJson.msg ?? sbJson.error ?? 'Invalid credentials',
          },
        });
        return;
      }

      res.json({
        data: {
          token: sbJson.access_token,
          user: { id: sbJson.user?.id, email: sbJson.user?.email },
        },
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL', message: (err as Error).message } });
    }
  });

  // All other API routes require Supabase auth
  app.use('/api', supabaseAuth);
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
