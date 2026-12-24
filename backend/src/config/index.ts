import { z } from 'zod';

const isVercel = !!process.env['VERCEL'];

/** `.env` files often carry blank placeholders (KEY=). Treat those as unset. */
const blankToUndefined = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default(isVercel ? '0.0.0.0' : '127.0.0.1'),
  DB_PATH: z.string().default(isVercel ? '/tmp/dawlance.sqlite' : './data/dawlance.sqlite'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  // Same backend, same operations — only the storage engine differs.
  // 'sqlite' => desktop POS, local file, synced to Supabase by `cloud/`.
  // 'postgres' => website deploy, talks to Supabase directly, no sync needed.
  DB_DRIVER: z.enum(['sqlite', 'postgres']).default('sqlite'),
  DATABASE_URL: z.string().optional(),
  // Branch-PC sync. Leave both unset to run fully offline; Sync Status then reports "not configured".
  CLOUD_URL: z.preprocess(blankToUndefined, z.string().url().refine(u => u.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u), 'CLOUD_URL must use https (http is only allowed for localhost)').optional()),
  DEVICE_TOKEN: z.preprocess(blankToUndefined, z.string().min(1).optional()),
  // Web only: optional Upstash Redis read-through cache. Off unless CACHE_ENABLED=1 and both values are set.
  CACHE_ENABLED: z.preprocess(v => v === '1' || v === 'true', z.boolean()).default(false),
  UPSTASH_REDIS_REST_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  UPSTASH_REDIS_REST_TOKEN: z.preprocess(blankToUndefined, z.string().min(1).optional()),
  JWT_SECRET: z.string().default('change-me-before-production'),
}).refine(
  (cfg) => cfg.DB_DRIVER !== 'postgres' || cfg.JWT_SECRET !== 'change-me-before-production',
  { message: 'JWT_SECRET must be set to a secure value when DB_DRIVER=postgres', path: ['JWT_SECRET'] },
);

export type BackendConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BackendConfig {
  return schema.parse(env);
}
