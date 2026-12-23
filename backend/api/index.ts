import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto';

// JWT ES256 signatures are raw r||s (64 bytes for P-256).
// Node's crypto.verify expects DER-encoded ASN.1 format.
function rawSigToDer(raw: Buffer): Buffer {
  if (raw.length !== 64) return raw;
  const r = raw.subarray(0, 32);
  const s = raw.subarray(32, 64);

  function encodeInt(buf: Buffer): Buffer {
    // Strip leading zeros but keep one if high bit set
    let i = 0;
    while (i < buf.length - 1 && buf[i] === 0) i++;
    const trimmed = buf.subarray(i);
    // Prepend 0x00 if high bit is set (positive integer)
    const needsPad = trimmed[0]! & 0x80;
    const len = trimmed.length + (needsPad ? 1 : 0);
    const out = Buffer.alloc(2 + len);
    out[0] = 0x02; // INTEGER tag
    out[1] = len;
    if (needsPad) {
      out[2] = 0x00;
      trimmed.copy(out, 3);
    } else {
      trimmed.copy(out, 2);
    }
    return out;
  }

  const rDer = encodeInt(r);
  const sDer = encodeInt(s);
  const seq = Buffer.alloc(2 + rDer.length + sDer.length);
  seq[0] = 0x30; // SEQUENCE tag
  seq[1] = rDer.length + sDer.length;
  rDer.copy(seq, 2);
  sDer.copy(seq, 2 + rDer.length);
  return seq;
}

console.log('[BOOT] api/index.ts loaded — v6');

let app: express.Express;
let bootError: Error | null = null;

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

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required for the web deployment');
  }

  // Fetch JWKS from Supabase to get the public key for ES256 verification
  console.log('[BOOT] fetching JWKS from', supabaseUrl);
  let jwks: { keys: Array<{ kid: string; kty: string; crv?: string; x?: string; y?: string; alg?: string; use?: string }> };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const jwksRes = await fetch(`${supabaseUrl}/auth/v1/.well-known/jwks.json`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!jwksRes.ok) {
        throw new Error(`JWKS HTTP ${jwksRes.status} ${jwksRes.statusText}`);
      }
      jwks = await jwksRes.json() as typeof jwks;
      break;
    } catch (e) {
      console.log(`[BOOT] JWKS attempt ${attempt}/3 failed:`, (e as Error).message);
      if (attempt === 3) throw new Error(`Failed to fetch JWKS after 3 attempts: ${(e as Error).message}`);
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  console.log('[BOOT] JWKS loaded, keys:', jwks.keys.map(k => ({ kid: k.kid, alg: k.alg, kty: k.kty })));

  // Build a kid → KeyObject map for fast lookup
  const publicKeys = new Map<string, KeyObject>();
  for (const jwk of jwks.keys) {
    try {
      const keyObj = createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' });
      publicKeys.set(jwk.kid, keyObj);
    } catch (e) {
      console.log('[BOOT] skipping JWK kid:', jwk.kid, (e as Error).message);
    }
  }
  if (publicKeys.size === 0) {
    throw new Error('No usable public keys found in Supabase JWKS');
  }
  console.log('[BOOT] loaded', publicKeys.size, 'public keys');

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

  // Supabase JWT auth middleware — verifies token with ES256 (ECDSA P-256)
  function supabaseAuth(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    const token = authHeader?.replace('Bearer ', '');
    if (!token) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token required', debug: 'no_auth_header' } });
      return;
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token', debug: `parts=${parts.length}` } });
      return;
    }

    try {
      const [headerB64, payloadB64, signatureB64] = parts;

      // Decode header to get kid and alg
      const jwtHeader = JSON.parse(base64urlDecode(headerB64!).toString()) as { alg: string; kid?: string };
      console.log('[AUTH] alg:', jwtHeader.alg, 'kid:', jwtHeader.kid);

      // Look up the public key by kid
      const key = jwtHeader.kid ? publicKeys.get(jwtHeader.kid) : publicKeys.values().next().value;
      if (!key) {
        res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Unknown signing key', debug: `kid=${jwtHeader.kid}, known=${[...publicKeys.keys()].join(',')}` } });
        return;
      }

      // Verify the signature — convert JWT raw r||s to DER for Node's crypto
      const data = Buffer.from(`${headerB64}.${payloadB64}`);
      const rawSig = base64urlDecode(signatureB64!);
      const derSig = rawSigToDer(rawSig);
      console.log('[AUTH] raw sig len:', rawSig.length, 'der sig len:', derSig.length);
      const valid = cryptoVerify('sha256', data, key, derSig);
      console.log('[AUTH] signature valid:', valid);

      if (!valid) {
        res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token signature', debug: 'sig_invalid' } });
        return;
      }

      // Decode and check claims
      const claims = JSON.parse(base64urlDecode(payloadB64!).toString()) as {
        sub?: string;
        email?: string;
        exp?: number;
        role?: string;
        iss?: string;
        aud?: string;
      };

      const now = Math.floor(Date.now() / 1000);
      if (claims.exp && claims.exp < now) {
        res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token expired', debug: `exp=${claims.exp}, now=${now}` } });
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
      console.log('[AUTH] OK — user:', claims.sub);
      next();
    } catch (err) {
      console.log('[AUTH] EXCEPTION:', (err as Error).message);
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Token verification failed', debug: `exception: ${(err as Error).message}` } });
    }
  }

  app = express();

  app.use(corsMiddleware);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ data: { status: 'ok', driver: 'postgres', version: 'v5-stubs', now: clock.nowIso() } });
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

  // Stub endpoints — not yet converted to async Postgres driver
  app.get('/api/inventory/stock', (_req: Request, res: Response) => {
    res.json({ data: { items: [], total: 0, page: 1, limit: 50 } });
  });
  app.get('/api/installments/templates', (_req: Request, res: Response) => {
    res.json({ data: [] });
  });
  app.get('/api/dashboard/:widget', (_req: Request, res: Response) => {
    res.json({ data: {} });
  });
  app.get('/api/customers', (_req: Request, res: Response) => {
    res.json({ data: { items: [], total: 0, page: 1, limit: 50 } });
  });
  app.get('/api/sales', (_req: Request, res: Response) => {
    res.json({ data: { items: [], total: 0, page: 1, limit: 50 } });
  });
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ data: [] });
  });
  app.get('/api/payments', (_req: Request, res: Response) => {
    res.json({ data: { items: [], total: 0, page: 1, limit: 50 } });
  });
  // Catch-all for any other /api route — return empty rather than 404
  app.all('/api/*', (req: Request, res: Response) => {
    console.log('[STUB] unhandled route:', req.method, req.path);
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
      res.status(500).json({
        error: 'BOOT_FAILED',
        message: bootError!.message,
        stack: bootError!.stack,
      });
    });
    return;
  }
  app(req, res);
}
