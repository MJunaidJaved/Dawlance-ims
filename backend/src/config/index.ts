import { z } from 'zod';

const isVercel = !!process.env['VERCEL'];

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
  JWT_SECRET: z.string().default('change-me-before-production'),
});

export type BackendConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BackendConfig {
  return schema.parse(env);
}
