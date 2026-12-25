import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createPublicKey, verify as cryptoVerify, type JsonWebKey, type KeyObject } from 'node:crypto';

console.log('[BOOT] api/index.ts loaded — v13');

// Money helpers — mirrors @dawlance/shared/money.ts exactly.
// Vercel can't resolve npm workspace packages at runtime, so we inline them.
type Paisa = number & { readonly __brand: 'Paisa' };
const roundHalfUp = (n: number): number => (n < 0 ? -Math.round(-n) : Math.round(n));
function paisa(n: number): Paisa {
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new Error(`Money must be an integer paisa value: ${n}`);
  return n as Paisa;
}
const addMoney = (a: Paisa, b: Paisa): Paisa => (a + b) as Paisa;
const subMoney = (a: Paisa, b: Paisa): Paisa => (a - b) as Paisa;
const mulMoney = (a: Paisa, k: number): Paisa => paisa(roundHalfUp(a * k));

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
let openPool: { end(): Promise<void> } | null = null;

/**
 * Builds the whole app: configuration, database, routes. A failure is remembered, not fatal: the next request after a short
 * pause builds it again, so a database that was briefly unreachable at start-up does not keep an instance broken until it is
 * replaced.
 */
async function boot(): Promise<void> {
  try {
    const { loadConfig } = await import('../src/config/index.js');
    const cfg = loadConfig();
    console.log('[BOOT] config loaded');

    if (!cfg.DATABASE_URL) throw new Error('DATABASE_URL is required');

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required');

    const pg = await import('pg');
    const { runtimeDatabaseUrl } = await import('../src/db/poolUrl.js');
    // Postgres returns SUM()/COUNT() (bigint) and numeric as TEXT, so "9" came back instead of 9 and screens compared
    // `qty === 0` or added amounts as strings. Money is whole paisa far below 2^53, so numbers are exact.
    pg.default.types.setTypeParser(20, (v: string) => Number(v));
    pg.default.types.setTypeParser(1700, (v: string) => Number(v));
    const pool = new pg.default.Pool({
      connectionString: runtimeDatabaseUrl({ DATABASE_POOL_URL: process.env.DATABASE_POOL_URL, DATABASE_URL: cfg.DATABASE_URL }),
      // Every Vercel instance opens its own pool, and many can run at once. Keep each pool small, and give connections back
      // quickly. The address is the transaction pooler (port 6543): see runtimeDatabaseUrl.
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 8_000,
      // Give up on a query that runs far too long (client side, so it works through any pooler).
      query_timeout: 20_000,
    });
    openPool = pool;
    // An idle connection that the pooler drops emits 'error'. With no listener Node treats that as fatal and the whole
    // function instance dies mid-request (the browser then sees a failure with no CORS headers). Log it; the pool replaces it.
    pool.on('error', (e: Error) => console.error('[POOL] idle connection error:', e.message));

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
    const { AnalyticsRepository } = await import('../src/repositories/analytics.repository.js');
    const { AnalyticsService } = await import('../src/services/analytics.service.js');
    const { AnalyticsController } = await import('../src/controllers/analytics.controller.js');
    const { analyticsRoutes } = await import('../src/routes/analytics.routes.js');
    const { dashboardRoutes } = await import('../src/routes/dashboard.routes.js');
    const { createReadCache } = await import('../src/cache/factory.js');
    const { webCoreRoutes } = await import('../src/web/coreRoutes.js');
    const { ValidationError, ConflictError } = await import('../src/utils/AppError.js');
    const { createCustomerSchema, validateBody } = await import('../src/validators/schemas.js');
    const { cachedGet, invalidateOnWrite } = await import('../src/middlewares/cacheRoute.js');
    const { LoginThrottle, LOGIN_WINDOW_MINUTES } = await import('../src/auth/loginThrottle.js');
    const { LoginAttemptRepository } = await import('../src/repositories/loginAttempt.repository.js');
    const { ExpenseRepository } = await import('../src/repositories/expense.repository.js');
    const { ExpenseService } = await import('../src/services/expense.service.js');
    const { ExpenseController } = await import('../src/controllers/expense.controller.js');
    const { expenseRoutes } = await import('../src/routes/expense.routes.js');
    // errorHandler inlined below for better Vercel debugging
    // JsonLogger not used — error handler inlined below
    const { UuidV7Generator } = await import('../src/utils/id.js');
    const { SystemClock } = await import('../src/utils/dates.js');


    // logger removed — using console.error in inline error handler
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
    const readCache = createReadCache(cfg);
    const loginThrottle = new LoginThrottle(new LoginAttemptRepository(driver), clock);
    /** Money data: short TTL as a safety net; every write through this API also invalidates (see invalidateOnWrite). */
    const CACHE_TTL_SECONDS = 30;
    const expenseRepo = new ExpenseRepository(driver);
    const expenseCtrl = new ExpenseController(new ExpenseService(expenseRepo, asyncAuditWriter, asyncUow, ids, clock), () => clock.today());
    const analyticsCtrl = new AnalyticsController(new AnalyticsService(new AnalyticsRepository(driver), expenseRepo, clock));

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
      res.json({ data: { status: 'ok', driver: 'postgres', version: 'v13', now: clock.nowIso() } });
    });

    app.post('/api/auth/login', async (req: Request, res: Response) => {
      try {
        const { email, password } = req.body as { email?: unknown; password?: unknown };
        if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
          res.status(400).json({ error: { code: 'VALIDATION', message: 'Email and password required' } });
          return;
        }
        // Vercel puts the real client address first in x-forwarded-for.
        const forwarded = req.headers['x-forwarded-for'];
        const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || req.ip || 'unknown';
        const throttleKey = LoginThrottle.keyFor(ip, email);
        if (await loginThrottle.isBlocked(throttleKey)) {
          res.setHeader('Retry-After', String(LOGIN_WINDOW_MINUTES * 60));
          res.status(429).json({ error: { code: 'TOO_MANY_ATTEMPTS', message: `Too many failed sign-in attempts. Try again in ${LOGIN_WINDOW_MINUTES} minutes.` } });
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
          // Only a rejected password counts; a Supabase outage (5xx) or its own rate limit (429) must not lock anyone out.
          if (sbRes.status < 500 && sbRes.status !== 429) await loginThrottle.recordFailure(throttleKey);
          res.status(401).json({ error: { code: 'AUTH_FAILED', message: sbJson.error_description ?? sbJson.msg ?? sbJson.error ?? 'Invalid credentials' } });
          return;
        }
        await loginThrottle.recordSuccess(throttleKey);
        res.json({ data: { token: sbJson.access_token, user: { id: sbJson.user?.id, email: sbJson.user?.email } } });
      } catch (err) {
        res.status(500).json({ error: { code: 'INTERNAL', message: (err as Error).message } });
      }
    });

    // Resolve the real branch + device ids once at boot (single-branch franchise)
    const branchRow = await pool.query<{ id: string }>(
      "SELECT id FROM branches WHERE is_active = 1 ORDER BY created_at LIMIT 1",
    );
    const defaultBranchId = branchRow.rows[0]?.id ?? 'web';
    const deviceRow = await pool.query<{ id: string }>(
      "SELECT id FROM devices WHERE status = 'active' ORDER BY created_at LIMIT 1",
    );
    const defaultDeviceId = deviceRow.rows[0]?.id ?? 'web';
    const userRow = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE is_active = 1 ORDER BY created_at LIMIT 1",
    );
    const defaultUserId = userRow.rows[0]?.id ?? 'unknown';
    console.log('[BOOT] default branch:', defaultBranchId, 'device:', defaultDeviceId, 'user:', defaultUserId);

    // Shop-PC sync (push / pull / summary) is proven by a per-device token, so it sits before the website login check
    const { createSyncServer } = await import('../src/web/syncServer.js');
    const syncServer = createSyncServer({ pool, ids, clock, onChanged: id => readCache.bump(id).catch(() => undefined) });
    app.use('/api/sync', syncServer.deviceRoutes());

    // Auth-protected routes
    app.use('/api', supabaseAuth);

    // Inject real branchId, deviceId, userId (the Supabase JWT doesn't carry them)
    app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
      if (req.actor) {
        req.actor = {
          ...req.actor,
          branchId: req.actor.branchId === 'web' ? defaultBranchId : req.actor.branchId,
          deviceId: req.actor.deviceId === 'web' ? defaultDeviceId : req.actor.deviceId,
          userId: defaultUserId,
        };
      }
      next();
    });

    // Any successful write clears this branch's cached reads before the client sees success.
    app.use('/api/sync', syncServer.adminRoutes(guard));
    app.use('/api', invalidateOnWrite(readCache));

    // Report reads that are safe to serve from cache (each guarded by report.read first).
    for (const name of ['overview', 'snapshot', 'trends', 'breakdown', 'hourly', 'collections', 'receivables']) {
      app.use(`/api/analytics/${name}`, guard.require('report.read'), cachedGet(readCache, CACHE_TTL_SECONDS));
    }

    app.use('/api/categories', categoryRoutes(categoryCtrl, guard));

    app.use('/api/products', productRoutes(productCtrl, guard));
    app.use('/api/analytics', analyticsRoutes(analyticsCtrl, guard));
    app.use('/api', webCoreRoutes({ driver, uow: asyncUow, ids, clock, guard }));
    app.use('/api/expenses', expenseRoutes(expenseCtrl, guard));
    // Web deploy: the cloud database is backed up by its host, so the in-app backup screen is informational only.
    app.get('/api/backups', (_r: Request, res: Response) => { res.json({ data: { supported: false, backups: [], last_backup_at: null, pending_restore: false, retention: 0 } }); });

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
    app.get('/api/installments/templates', asyncRoute(async (_r: Request, res: Response) => {
      const rows = await driver.all<Record<string, unknown>>(
        `SELECT id, name, sale_type, pricing_method, markup_value, installments_count, frequency, advance_type, advance_value,
                guarantors_required, credit_days
         FROM plan_templates
         WHERE is_active = 1 AND deleted_at IS NULL
         ORDER BY sale_type, installments_count`,
      );
      res.json({ data: rows });
    }));
    // Dashboard lists (same queries the desktop uses) and report reads: cached when Redis is enabled.
    app.use('/api/dashboard', guard.require('report.read'), cachedGet(readCache, CACHE_TTL_SECONDS), dashboardRoutes(analyticsCtrl));
    app.get('/api/customers', asyncRoute(async (req: Request, res: Response) => {
      // `q` is the sale screen's search box: name, phone or customer code. No `q` = the full customer list.
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 60) : '';
      const like = `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`;
      const rows = await driver.all<Record<string, unknown>>(
        `SELECT c.id, c.customer_code, c.full_name, c.phone, c.cnic, c.address, c.status, c.credit_limit, c.created_at,
                COALESCE(b.balance, 0) AS balance
         FROM customers c
         LEFT JOIN v_customer_balance b ON b.customer_id = c.id
         WHERE c.deleted_at IS NULL
           ${q ? `AND (LOWER(c.full_name) LIKE LOWER(?) ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR LOWER(c.customer_code) LIKE LOWER(?) ESCAPE '\\')` : ''}
         ORDER BY c.full_name
         LIMIT 500`,
        q ? [like, like, like] : [],
      );
      res.json({ data: rows });
    }));

    // Create a customer (same fields and rules as the desktop: phone is unique, the client id makes a retry safe).
    app.post('/api/customers', guard.require('customer.create'), asyncRoute(async (req: Request, res: Response) => {
      const actor = req.actor!;
      const input = validateBody(createCustomerSchema, req.body);
      const customerId = input.id ?? ids.next();

      const find = (id: string) => driver.get<{ id: string; customer_code: string }>('SELECT id, customer_code FROM customers WHERE id = ?', [id]);
      const existing = await find(customerId);
      if (existing) { res.status(201).json({ data: { id: existing.id, customerCode: existing.customer_code } }); return; }

      const samePhone = await driver.get<{ id: string }>('SELECT id FROM customers WHERE phone = ? AND deleted_at IS NULL', [input.phone]);
      if (samePhone) throw new ConflictError('DUPLICATE_PHONE', `A customer with phone ${input.phone} already exists`);

      try {
        const result = await asyncUow.run(async (tx) => {
          const br = await tx.get<{ code: string }>('SELECT code FROM branches WHERE id = ?', [actor.branchId]);
          const dev = await tx.get<{ code: string }>('SELECT code FROM devices WHERE id = ?', [actor.deviceId]);
          if (!br || !dev) throw new ValidationError('NOT_CONFIGURED', 'This site has no branch or device set up yet');
          // document_sequences only allows the known document types, and the desktop already derives customer codes from
          // the 'sale' counter (S -> C), so the web does the same: codes stay unique and look identical on both sides.
          const seq = await tx.get<{ next_number: number }>(
            `INSERT INTO document_sequences (device_id, doc_type, next_number) VALUES (?, 'sale', 1)
             ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1
             RETURNING next_number`,
            [actor.deviceId],
          );
          const customerCode = `${br.code}-${dev.code}-C${Number(seq!.next_number).toString().padStart(6, '0')}`;
          const now = clock.nowIso();
          await tx.run(
            `INSERT INTO customers (id, customer_code, full_name, father_or_husband, cnic, phone, phone_alt, address, work_address,
               occupation, monthly_income, credit_limit, status, notes, home_branch_id, created_by, device_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`,
            [customerId, customerCode, input.fullName, input.fatherOrHusband ?? null, input.cnic ?? null, input.phone, input.phoneAlt ?? null,
             input.address ?? null, input.workAddress ?? null, input.occupation ?? null, input.monthlyIncome ?? null, input.creditLimit ?? null,
             input.notes ?? null, actor.branchId, actor.userId, actor.deviceId, now, now],
          );
          await tx.run(
            `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at)
             VALUES (?, 'customers', ?, 'insert', ?, ?, ?, ?)`,
            [ids.next(), customerId, JSON.stringify({ full_name: input.fullName, phone: input.phone }), actor.userId, actor.deviceId, now],
          );
          return { id: customerId, customerCode };
        });
        res.status(201).json({ data: result });
      } catch (err) {
        // A double tap sends the same id twice; the loser hits the primary key. Answer like the idempotency check does.
        if ((err as { code?: string }).code === '23505') {
          const dup = await find(customerId);
          if (dup) { res.status(201).json({ data: { id: dup.id, customerCode: dup.customer_code } }); return; }
        }
        throw err;
      }
    }));

    // ── Sales ────────────────────────────────────────────────────────────
    app.get('/api/sales', asyncRoute(async (req: Request, res: Response) => {
      const branchId = req.actor!.branchId;
      const q = req.query as Record<string, string | undefined>;
      let where = 'WHERE s.branch_id = ?';
      const params: unknown[] = [branchId];
      if (q['sale_type'] && q['sale_type'] !== 'all') {
        where += ' AND s.sale_type = ?';
        params.push(q['sale_type']);
      }
      const rows = await driver.all<Record<string, unknown>>(
        `SELECT
           s.id, s.sale_no, s.sale_type, s.sale_date, s.total_payable, s.created_at,
           c.full_name AS customer_name,
           COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS amount_paid,
           s.total_payable - COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.sale_id = s.id), 0) AS balance
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         ${where}
         ORDER BY s.created_at DESC
         LIMIT 500`,
        params,
      );
      res.json({ data: rows });
    }));

    app.get('/api/sales/:id', asyncRoute(async (req: Request, res: Response) => {
      const sale = await driver.get<Record<string, unknown>>(
        'SELECT * FROM sales WHERE id = ?', [req.params['id']],
      );
      if (!sale) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sale not found' } }); return; }
      const items = await driver.all<Record<string, unknown>>(
        `SELECT si.*, p.name AS product_name, p.model_code
         FROM sale_items si
         JOIN products p ON p.id = si.product_id
         WHERE si.sale_id = ?`,
        [req.params['id']],
      );
      res.json({ data: { ...sale, items } });
    }));

    app.post('/api/sales', asyncRoute(async (req: Request, res: Response) => {
      const actor = req.actor!;
      const b = req.body;

      const input = {
        id: b.id ?? undefined as string | undefined,
        customerId: b.customerId ?? b.customer_id ?? undefined as string | undefined,
        saleType: (b.saleType ?? b.sale_type) as string,
        saleDate: (b.saleDate ?? b.sale_date) as string,
        planTemplateId: b.planTemplateId ?? b.plan_template_id ?? undefined as string | undefined,
        advanceAmount: b.advanceAmount ?? b.advance_paisa ?? undefined as number | undefined,
        notes: b.notes ?? undefined as string | undefined,
        discountAmount: b.discountAmount ?? b.discount_amount ?? undefined as number | undefined,
        paymentMethod: (b.paymentMethod ?? b.payment_method ?? 'cash') as string,
        amountTendered: (b.amountTendered ?? b.amount_tendered ?? undefined) as number | undefined,
        transactionRef: (b.transactionRef ?? b.transaction_ref ?? undefined) as string | undefined,
        items: ((b.items ?? []) as Record<string, unknown>[]).map(it => ({
          productId: (it.productId ?? it.product_id) as string,
          stockUnitId: (it.stockUnitId ?? it.stock_unit_id ?? null) as string | null,
          quantity: Number(it.quantity),
          unitCashPrice: Number(it.unitCashPrice ?? it.unit_cash_price ?? it.unitSalePrice ?? it.unit_sale_price ?? 0),
          unitSalePrice: Number(it.unitSalePrice ?? it.unit_sale_price ?? 0),
          unitCost: Number(it.unitCost ?? it.unit_cost ?? 0),
          lineDiscount: Number(it.lineDiscount ?? it.line_discount ?? 0),
        })),
      };

      if (!input.items.length) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Sale must have at least one item' } });
        return;
      }
      if (input.saleType !== 'cash' && !input.customerId) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Customer is required for non-cash sales' } });
        return;
      }

      const SALE_TYPES = ['cash', 'credit', 'installment', 'bank_installment'];
      const isMoney = (n: number): boolean => Number.isInteger(n) && n >= 0;
      if (!SALE_TYPES.includes(input.saleType)) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Unknown sale type' } });
        return;
      }
      const PAY_METHODS = ['cash', 'bank', 'jazzcash', 'easypaisa', 'bank_card'];
      if (!PAY_METHODS.includes(input.paymentMethod) || (input.amountTendered !== undefined && !isMoney(Number(input.amountTendered)))) {
        res.status(400).json({ error: { code: 'VALIDATION', message: 'Unknown payment method or amount received' } });
        return;
      }
      for (const it of input.items) {
        if (!it.productId || !Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 10_000
          || !isMoney(it.unitCashPrice) || !isMoney(it.unitSalePrice) || !isMoney(it.unitCost) || !isMoney(it.lineDiscount)) {
          res.status(400).json({ error: { code: 'VALIDATION', message: 'Each item needs a whole quantity of at least 1 and whole-paisa prices' } });
          return;
        }
      }

      const saleId = input.id ?? ids.next();

      // Idempotency: a retry of a sale that already committed gets the same answer, even if its stock is gone now.
      const existing = await driver.get<{ id: string; sale_no: string }>('SELECT id, sale_no FROM sales WHERE id = ?', [saleId]);
      if (existing) {
        res.status(201).json({ data: { id: existing.id, saleNo: existing.sale_no } });
        return;
      }

      // Look up real unit costs from products (frontend may send 0)
      for (const item of input.items) {
        if (item.unitCost === 0) {
          const prod = await driver.get<{ cost_price: number }>('SELECT cost_price FROM products WHERE id = ?', [item.productId]);
          if (prod) item.unitCost = prod.cost_price;
        }
      }

      let result: { id: string; saleNo: string; receiptNo?: string; tendered?: number; changeDue?: number };
      try {
        result = await asyncUow.run(async (tx) => {
          const br = await tx.get<{ id: string; code: string }>('SELECT id, code FROM branches WHERE id = ?', [actor.branchId]);
          if (!br) throw new Error('Branch not found');
          const dev = await tx.get<{ id: string; code: string }>('SELECT id, code FROM devices WHERE id = ?', [actor.deviceId]);
          if (!dev) throw new Error('Device not found');
          const now = clock.nowIso();

          // Two sales of the last unit must not both pass: lock each product (in a fixed order, so
          // concurrent sales cannot deadlock) until this transaction ends, then check stock.
          for (const productId of [...new Set(input.items.map(i => i.productId))].sort()) {
            await tx.run('SELECT pg_advisory_xact_lock(hashtext(?))', [productId]);
          }
          for (const item of input.items) {
            const stock = await tx.get<{ qty_on_hand: number }>(
              'SELECT qty_on_hand FROM v_stock_on_hand WHERE branch_id = ? AND product_id = ?',
              [actor.branchId, item.productId],
            );
            const onHand = Number(stock?.qty_on_hand ?? 0);
            if (onHand < item.quantity) {
              const p = await tx.get<{ name: string }>('SELECT name FROM products WHERE id = ?', [item.productId]);
              throw new ValidationError('INSUFFICIENT_STOCK', `Not enough stock for ${p?.name ?? item.productId}. Available: ${onHand}, requested: ${item.quantity}`);
            }
          }

          // Document sequence
          const seqRow = await tx.get<{ next_number: number }>(
            `INSERT INTO document_sequences (device_id, doc_type, next_number)
             VALUES (?, 'sale', 1)
             ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1
             RETURNING next_number`,
            [actor.deviceId],
          );
          const saleNo = `${br.code}-${dev.code}-S${(seqRow!.next_number).toString().padStart(6, '0')}`;

          // Compute totals
          let subtotalCash = paisa(0);
          let totalPayable = paisa(0);
          const itemRows: Array<{
            id: string; sale_id: string; product_id: string; stock_unit_id: string | null;
            quantity: number; unit_cash_price: number; unit_sale_price: number;
            unit_cost: number; line_discount: number; line_total: number;
          }> = [];

          for (const item of input.items) {
            const lineTotal = mulMoney(paisa(item.unitSalePrice), item.quantity);
            const lineCash = mulMoney(paisa(item.unitCashPrice), item.quantity);
            const lineDiscount = paisa(item.lineDiscount);
            subtotalCash = addMoney(subtotalCash, lineCash);
            totalPayable = addMoney(totalPayable, subMoney(lineTotal, lineDiscount));
            itemRows.push({
              id: ids.next(),
              sale_id: saleId,
              product_id: item.productId,
              stock_unit_id: item.stockUnitId,
              quantity: item.quantity,
              unit_cash_price: item.unitCashPrice,
              unit_sale_price: item.unitSalePrice,
              unit_cost: item.unitCost,
              line_discount: item.lineDiscount,
              line_total: subMoney(lineTotal, lineDiscount),
            });
          }

          const discountAmount = paisa(input.discountAmount ?? 0);
          totalPayable = subMoney(totalPayable, discountAmount);
          const markupAmount = subMoney(totalPayable, subtotalCash);

          // Insert sale
          await tx.run(
            `INSERT INTO sales (id, sale_no, branch_id, customer_id, sale_type, sale_date, salesperson_id,
             subtotal_cash_price, discount_amount, discount_approved_by, markup_amount, total_payable,
             bank_name, bank_fee_amount, plan_template_id, is_opening_balance, import_batch_id,
             notes, created_by, device_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [saleId, saleNo, actor.branchId, input.customerId ?? null, input.saleType,
             input.saleDate, actor.userId, subtotalCash, discountAmount, null,
             markupAmount, totalPayable, null, 0, input.planTemplateId ?? null,
             0, null, input.notes ?? null, actor.userId, actor.deviceId, now],
          );

          // Insert items + stock movements
          for (const ir of itemRows) {
            await tx.run(
              `INSERT INTO sale_items (id, sale_id, product_id, stock_unit_id, quantity,
               unit_cash_price, unit_sale_price, unit_cost, line_discount, line_total)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [ir.id, ir.sale_id, ir.product_id, ir.stock_unit_id, ir.quantity,
               ir.unit_cash_price, ir.unit_sale_price, ir.unit_cost, ir.line_discount, ir.line_total],
            );

            await tx.run(
              `INSERT INTO stock_movements (id, branch_id, product_id, stock_unit_id, qty_change,
               movement_type, ref_type, ref_id, unit_cost, reason, approved_by, created_by, device_id, created_at)
               VALUES (?, ?, ?, ?, ?, 'sale', 'sale', ?, ?, NULL, NULL, ?, ?, ?)`,
              [ids.next(), actor.branchId, ir.product_id, ir.stock_unit_id, -ir.quantity,
               saleId, ir.unit_cost, actor.userId, actor.deviceId, now],
            );
          }

          // A cash sale is paid on the spot: record the payment in the same transaction. Cash over the
          // total is change, handed back now; online and card payments must be exact and wait for verification.
          let cashReceipt: { receiptNo: string; tendered: number; changeDue: number } | undefined;
          if (input.saleType === 'cash' && totalPayable > 0) {
            const tendered = Number(input.amountTendered ?? totalPayable);
            if (tendered < totalPayable) {
              throw new ValidationError('CASH_SHORT', `Amount received (${tendered}) is less than the total (${totalPayable})`);
            }
            if (input.paymentMethod !== 'cash' && tendered !== totalPayable) {
              throw new ValidationError('EXACT_AMOUNT_REQUIRED', 'Online and card payments must be for the exact total; change can only be given for cash');
            }
            if (input.paymentMethod !== 'cash' && !input.transactionRef) {
              throw new ValidationError('TRANSACTION_REF_REQUIRED', 'Enter the transaction reference for a non-cash payment');
            }
            const changeDue = subMoney(paisa(tendered), totalPayable);
            const rcptSeq = await tx.get<{ next_number: number }>(
              `INSERT INTO document_sequences (device_id, doc_type, next_number)
               VALUES (?, 'receipt', 1)
               ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1
               RETURNING next_number`,
              [actor.deviceId],
            );
            const receiptNo = `${br.code}-${dev.code}-R${Number(rcptSeq!.next_number).toString().padStart(6, '0')}`;
            await tx.run(
              `INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, purpose, method, amount, transaction_ref,
                 needs_verification, received_by, received_at, device_id, created_at, tendered_amount, change_amount)
               VALUES (?, ?, ?, ?, ?, 'cash_sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [ids.next(), receiptNo, actor.branchId, input.customerId ?? null, saleId, input.paymentMethod, totalPayable,
               input.transactionRef ?? null, input.paymentMethod === 'cash' ? 0 : 1, actor.userId, now, actor.deviceId, now, tendered, changeDue],
            );
            cashReceipt = { receiptNo, tendered, changeDue };
          }

          // Audit log
          await tx.run(
            `INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at)
             VALUES (?, 'sales', ?, 'insert', ?, ?, ?, ?)`,
            [ids.next(), saleId, JSON.stringify({ sale_no: saleNo, total_payable: totalPayable, items: itemRows.length }),
             actor.userId, actor.deviceId, now],
          );

          return { id: saleId, saleNo, ...(cashReceipt ?? {}) };
        });
      } catch (err) {
        // Two identical submits can both pass the check above; the loser hits the primary key.
        // The sale already exists, so answer exactly as the idempotency check would.
        if ((err as { code?: string }).code === '23505') {
          const dup = await driver.get<{ id: string; sale_no: string }>('SELECT id, sale_no FROM sales WHERE id = ?', [saleId]);
          if (dup) { res.status(201).json({ data: { id: dup.id, saleNo: dup.sale_no } }); return; }
        }
        throw err;
      }

      res.status(201).json({ data: result });
    }));

    app.get('/api/settings', (_r: Request, res: Response) => { res.json({ data: [] }); });
    app.get('/api/payments', asyncRoute(async (req: Request, res: Response) => {
      const branchId = req.actor!.branchId;
      const rows = await driver.all<Record<string, unknown>>(
        `SELECT p.id, p.receipt_no, p.method, p.amount, p.received_at,
                p.needs_verification, p.purpose,
                c.full_name AS customer_name,
                CASE WHEN p.needs_verification = 0 THEN 1
                     WHEN (SELECT pv.decision FROM payment_verifications pv WHERE pv.payment_id = p.id ORDER BY pv.decided_at DESC LIMIT 1) = 'verified' THEN 1
                     ELSE 0 END AS verified
         FROM payments p
         LEFT JOIN customers c ON c.id = p.customer_id
         WHERE p.branch_id = ?
         ORDER BY p.created_at DESC
         LIMIT 500`,
        [branchId],
      );
      res.json({ data: rows });
    }));

    // The web build has no cloud sync (it talks to the cloud database directly).
    app.get('/api/sync/status', (_r: Request, res: Response) => {
      res.json({ data: { connection: 'not_configured', configured: false, outbox_count: 0, failing_count: 0, last_push: null, last_pull: null, last_error: null, conflict_count: 0 } });
    });
    app.get('/api/sync/conflicts', (_r: Request, res: Response) => { res.json({ data: [] }); });

    // Anything not implemented on the web build. Reads return empty lists; writes are refused so the app
    // never reports a save that did not happen.
    app.all('/api/*', (req: Request, res: Response) => {
      if (req.method === 'GET') { res.json({ data: [] }); return; }
      res.status(501).json({ error: { code: 'NOT_AVAILABLE_ON_WEB', message: 'This action is not available in the web version yet. Use the desktop app on the branch PC.' } });
    });

    // Error handler — expose message on Vercel for debugging
    app.use(((err: unknown, req: Request, res: Response, _next: NextFunction) => {
      console.error('[ERROR]', req.method, req.path, err instanceof Error ? err.message : err);
      if (err instanceof Error && err.stack) console.error(err.stack);
      const status = (err as { status?: number }).status ?? 500;
      const code = (err as { code?: string }).code ?? 'INTERNAL_ERROR';
      const message = err instanceof Error ? err.message : 'Internal server error';
      res.status(status).json({ error: { code, message } });
    }) as express.ErrorRequestHandler);
    console.log('[BOOT] app ready');

    bootError = null;
  } catch (err) {
    console.error('[BOOT] FATAL:', err);
    await openPool?.end().catch(() => undefined); // do not leak the connections of a failed start
    openPool = null;
    bootError = err instanceof Error ? err : new Error(String(err));
    app = express();
    app.use(corsMiddleware);
  }
}

const BOOT_RETRY_AFTER_MS = 5_000;
let booting: Promise<void> = boot();
let lastBootAttempt = Date.now();

export default async function handler(req: Request, res: Response) {
  await booting;
  if (bootError && Date.now() - lastBootAttempt >= BOOT_RETRY_AFTER_MS) {
    lastBootAttempt = Date.now();
    booting = boot();
    await booting;
  }
  if (bootError) {
    corsMiddleware(req, res, () => {
      res.status(500).json({ error: 'BOOT_FAILED', message: bootError!.message });
    });
    return;
  }
  app(req, res);
}
