import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto';

console.log('[BOOT] api/index.ts loaded — v7');

// ── Helpers ──────────────────────────────────────────────────────────

function base64urlDecode(str: string): Buffer {
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

// JWT ES256 signatures are raw r||s (64 bytes for P-256).
// Node crypto.verify expects DER-encoded ASN.1.
function rawSigToDer(raw: Buffer): Buffer {
  if (raw.length !== 64) return raw;
  const r = raw.subarray(0, 32);
  const s = raw.subarray(32, 64);

  function encodeInt(buf: Buffer): Buffer {
    let i = 0;
    while (i < buf.length - 1 && buf[i] === 0) i++;
    const trimmed = buf.subarray(i);
    const needsPad = trimmed[0]! & 0x80;
    const len = trimmed.length + (needsPad ? 1 : 0);
    const out = Buffer.alloc(2 + len);
    out[0] = 0x02;
    out[1] = len;
    if (needsPad) { out[2] = 0x00; trimmed.copy(out, 3); }
    else { trimmed.copy(out, 2); }
    return out;
  }

  const rDer = encodeInt(r);
  const sDer = encodeInt(s);
  const seq = Buffer.alloc(2 + rDer.length + sDer.length);
  seq[0] = 0x30;
  seq[1] = rDer.length + sDer.length;
  rDer.copy(seq, 2);
  sDer.copy(seq, 2 + rDer.length);
  return seq;
}

function corsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin ?? '';
  const allowed =
    origin === '' ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    origin === 'https://dawlance-ims-fin8.vercel.app' ||
    origin.endsWith('.vercel.app');
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-device-id,x-branch-id');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
}

// ── Lazy JWKS cache ──────────────────────────────────────────────────

let cachedKeys: Map<string, KeyObject> | null = null;
let jwksFetchPromise: Promise<Map<string, KeyObject>> | null = null;

async function getPublicKeys(supabaseUrl: string): Promise<Map<string, KeyObject>> {
  if (cachedKeys) return cachedKeys;
  if (jwksFetchPromise) return jwksFetchPromise;

  jwksFetchPromise = (async () => {
    console.log('[JWKS] fetching from', supabaseUrl);
    const res = await fetch(`${supabaseUrl}/auth/v1/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`JWKS HTTP ${res.status}`);
    const jwks = await res.json() as { keys: Array<Record<string, unknown> & { kid: string }> };

    const keys = new Map<string, KeyObject>();
    for (const jwk of jwks.keys) {
      try {
        keys.set(jwk.kid, createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' }));
      } catch (e) {
        console.log('[JWKS] skip kid', jwk.kid, (e as Error).message);
      }
    }
    if (keys.size === 0) throw new Error('No usable keys in JWKS');
    console.log('[JWKS] loaded', keys.size, 'keys');
    cachedKeys = keys;
    return keys;
  })();

  try {
    return await jwksFetchPromise;
  } catch (e) {
    jwksFetchPromise = null; // allow retry on next request
    throw e;
  }
}

// ── Boot ─────────────────────────────────────────────────────────────

let app: express.Express;
let bootError: Error | null = null;

try {
  const { loadConfig } = await import('../src/config/index.js');
  const cfg = loadConfig();
  console.log('[BOOT] config loaded');

  if (!cfg.DATABASE_URL) throw new Error('DATABASE_URL is required');

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required');

  const pg = await import('pg');
  const pool = new pg.default.Pool({
    connectionString: cfg.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  await pool.query('SELECT 1 AS ok');
  console.log('[BOOT] pg OK');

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
  const { asyncRoute } = await import('../src/middlewares/asyncRoute.js');
  const { PermissionGuard } = await import('../src/middlewares/permission.js');
  const { buildErrorHandler } = await import('../src/middlewares/errorHandler.js');
  const { JsonLogger } = await import('../src/utils/logger.js');
  const { UuidV7Generator } = await import('../src/utils/id.js');
  const { SystemClock } = await import('../src/utils/dates.js');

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

  // Async auth middleware — lazy-loads JWKS on first request
  async function supabaseAuth(req: Request, res: Response, next: NextFunction) {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token required' } });
      return;
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token' } });
      return;
    }

    try {
      const [headerB64, payloadB64, signatureB64] = parts;
      const jwtHeader = JSON.parse(base64urlDecode(headerB64!).toString()) as { alg: string; kid?: string };

      const keys = await getPublicKeys(supabaseUrl!);
      const key = jwtHeader.kid ? keys.get(jwtHeader.kid) : keys.values().next().value;
      if (!key) {
        res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Unknown signing key' } });
        return;
      }

      const data = Buffer.from(`${headerB64}.${payloadB64}`);
      const derSig = rawSigToDer(base64urlDecode(signatureB64!));
      if (!cryptoVerify('sha256', data, key, derSig)) {
        res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid signature' } });
        return;
      }

      const claims = JSON.parse(base64urlDecode(payloadB64!).toString()) as {
        sub?: string; email?: string; exp?: number;
      };

      if (claims.exp && claims.exp < Math.floor(Date.now() / 1000)) {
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
    } catch (err) {
      console.log('[AUTH] error:', (err as Error).message);
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token verification failed' } });
    }
  }

  app = express();
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));

  // Public endpoints (no auth)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ data: { status: 'ok', driver: 'postgres', version: 'v7', now: clock.nowIso() } });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Email and password required' } });
        return;
      }
      const sbRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': supabaseAnonKey! },
        body: JSON.stringify({ email, password }),
      });
      const sbJson = await sbRes.json() as {
        access_token?: string; user?: { id: string; email: string };
        error?: string; error_description?: string; msg?: string;
      };
      if (!sbRes.ok || !sbJson.access_token) {
        res.status(401).json({ error: { code: 'AUTH_FAILED', message: sbJson.error_description ?? sbJson.msg ?? sbJson.error ?? 'Invalid credentials' } });
        return;
      }
      res.json({ data: { token: sbJson.access_token, user: { id: sbJson.user?.id, email: sbJson.user?.email } } });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL', message: (err as Error).message } });
    }
  });

  // Resolve the real branch id once at boot (single-branch franchise)
  const branchRow = await pool.query<{ id: string }>(
    "SELECT id FROM branches WHERE is_active = 1 ORDER BY created_at LIMIT 1",
  );
  const defaultBranchId = branchRow.rows[0]?.id ?? 'web';
  console.log('[BOOT] default branch:', defaultBranchId);

  // Auth-protected routes
  app.use('/api', supabaseAuth);

  // Inject the real branchId (the JWT doesn't carry it)
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    if (req.actor && req.actor.branchId === 'web') {
      req.actor = { ...req.actor, branchId: defaultBranchId };
    }
    next();
  });

  // Debug wrapper: log what the category endpoint actually returns
  app.use('/api/categories', (req: Request, res: Response, next: NextFunction) => {
    const origJson = res.json.bind(res);
    res.json = function (body: unknown) {
      const d = (body as Record<string, unknown>)?.data;
      console.log('[DEBUG /api/categories]', req.method, 'isArray:', Array.isArray(d), 'type:', typeof d, 'length:', Array.isArray(d) ? d.length : 'N/A');
      return origJson(body);
    } as typeof res.json;
    next();
  }, categoryRoutes(categoryCtrl, guard));

  app.use('/api/products', productRoutes(productCtrl, guard));

  // Inventory stock — live query against Postgres
  app.get('/api/inventory/stock', asyncRoute(async (req: Request, res: Response) => {
    const branchId = req.actor!.branchId;
    const rows = await driver.all<Record<string, unknown>>(
      `SELECT
         s.branch_id, s.product_id, s.qty_on_hand,
         p.name AS product_name, p.model_code, p.cost_price AS unit_cost,
         COALESCE(cat.name, '') AS category_name,
         COALESCE(b.name, '') AS branch_name
       FROM v_stock_on_hand s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       LEFT JOIN branches b ON b.id = s.branch_id
       WHERE s.branch_id = ? AND p.deleted_at IS NULL
       ORDER BY p.name`,
      [branchId],
    );
    res.json({ data: rows });
  }));
  app.get('/api/installments/templates', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/dashboard/summary', asyncRoute(async (req: Request, res: Response) => {
    const branchId = req.actor!.branchId;
    const lowStock = await driver.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       WHERE p.deleted_at IS NULL AND p.is_active = 1
         AND COALESCE(s.qty_on_hand, 0) <= COALESCE(p.reorder_level, 5)`,
      [branchId],
    );
    res.json({ data: { today_sales_count: 0, today_sales_amount: 0, outstanding_credit: 0, active_installments: 0, low_stock_count: Number(lowStock?.cnt ?? 0) } });
  }));
  app.get('/api/dashboard/today-sales', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/dashboard/upcoming-dues', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/dashboard/low-stock', asyncRoute(async (req: Request, res: Response) => {
    const branchId = req.actor!.branchId;
    const rows = await driver.all<Record<string, unknown>>(
      `SELECT p.id, p.name, p.model_code, p.reorder_level,
              COALESCE(s.qty_on_hand, 0) AS qty_on_hand,
              COALESCE(cat.name, '') AS category_name
       FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE p.deleted_at IS NULL AND p.is_active = 1
         AND COALESCE(s.qty_on_hand, 0) <= COALESCE(p.reorder_level, 5)
       ORDER BY COALESCE(s.qty_on_hand, 0) ASC
       LIMIT 20`,
      [branchId],
    );
    res.json({ data: rows });
  }));
  app.get('/api/dashboard/:widget', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/customers', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/sales', (_r: Request, res: Response) => { res.json({ data: { items: [], total: 0, page: 1, limit: 50 } }); });
  app.get('/api/settings', (_r: Request, res: Response) => { res.json({ data: [] }); });
  app.get('/api/payments', (_r: Request, res: Response) => { res.json({ data: { items: [], total: 0, page: 1, limit: 50 } }); });

  // Catch-all — empty data instead of 404
  app.all('/api/*', (req: Request, res: Response) => {
    console.log('[STUB]', req.method, req.path);
    res.json({ data: req.method === 'GET' ? [] : {} });
  });

  app.use(buildErrorHandler(logger));
  console.log('[BOOT] app ready');

} catch (err) {
  console.error('[BOOT] FATAL:', err);
  bootError = err instanceof Error ? err : new Error(String(err));
  app = express();
  app.use(corsMiddleware);
}

export default function handler(req: Request, res: Response) {
  if (bootError) {
    corsMiddleware(req, res, () => {
      res.status(500).json({ error: 'BOOT_FAILED', message: bootError!.message });
    });
    return;
  }
  app(req, res);
}
