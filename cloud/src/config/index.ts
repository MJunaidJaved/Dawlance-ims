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
}

export function loadConfig(): CloudConfig {
  const databaseUrl = requireEnv('DATABASE_URL');
  const databasePoolUrl = optionalEnv('DATABASE_POOL_URL') ?? databaseUrl;

  return {
    port: Number(process.env['PORT'] ?? '4000'),
    databaseUrl,
    databasePoolUrl,
    supabaseUrl: optionalEnv('SUPABASE_URL'),
    supabaseServiceKey: optionalEnv('SUPABASE_SERVICE_KEY'),
    cloudinaryCloudName: requireEnv('CLOUDINARY_CLOUD_NAME'),
    cloudinaryApiKey: requireEnv('CLOUDINARY_API_KEY'),
    cloudinaryApiSecret: requireEnv('CLOUDINARY_API_SECRET'),
  };
}
