import { runtimeDatabaseUrl } from '../db/poolUrl.js';

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required env var: ${name}`);
  return val;
}

function optionalEnv(name: string): string | undefined {
  return process.env[name] || undefined;
}

export interface CloudConfig {
  readonly port: number;
  /** Direct connection — use only for migrations */
  readonly databaseUrl: string;
  /** Session/transaction pooler — use for all runtime queries */
  readonly databasePoolUrl: string;
  readonly supabaseUrl?: string | undefined;
  readonly supabaseServiceKey?: string | undefined;
  readonly cloudinaryCloudName: string;
  readonly cloudinaryApiKey: string;
  readonly cloudinaryApiSecret: string;
  /** Optional: lets this server clear the web app's Redis cache after a sync batch. Off unless enabled and complete. */
  readonly cacheEnabled: boolean;
  readonly upstashUrl?: string | undefined;
  readonly upstashToken?: string | undefined;
}

export function loadConfig(): CloudConfig {
  const databaseUrl = requireEnv('DATABASE_URL');
  const databasePoolUrl = runtimeDatabaseUrl(databaseUrl, optionalEnv('DATABASE_POOL_URL'));

  return {
    port: Number(process.env['PORT'] ?? '4000'),
    databaseUrl,
    databasePoolUrl,
    supabaseUrl: optionalEnv('SUPABASE_URL'),
    supabaseServiceKey: optionalEnv('SUPABASE_SERVICE_KEY'),
    cloudinaryCloudName: requireEnv('CLOUDINARY_CLOUD_NAME'),
    cloudinaryApiKey: requireEnv('CLOUDINARY_API_KEY'),
    cloudinaryApiSecret: requireEnv('CLOUDINARY_API_SECRET'),
    cacheEnabled: ['1', 'true'].includes(process.env['CACHE_ENABLED'] ?? ''),
    upstashUrl: optionalEnv('UPSTASH_REDIS_REST_URL'),
    upstashToken: optionalEnv('UPSTASH_REDIS_REST_TOKEN'),
  };
}
