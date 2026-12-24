/**
 * Which database address the running website should use.
 *
 * Supabase offers two poolers on the same host. The SESSION pooler (port 5432) gives each client its own connection for as
 * long as it stays connected and allows only 15 clients in total (the "pool size"). A website that runs as many short-lived
 * serverless instances fills those 15 slots, after which every request fails with EMAXCONNSESSION. The TRANSACTION pooler
 * (port 6543) lends a connection only for the length of one transaction, so many instances share a handful of connections.
 *
 * Order: an explicit DATABASE_POOL_URL wins; otherwise a Supabase pooler address on the session port is switched to the
 * transaction port; anything else (a direct or local database) is used exactly as given.
 */
export function runtimeDatabaseUrl(env: { DATABASE_POOL_URL?: string | undefined; DATABASE_URL?: string | undefined }): string | undefined {
  const explicit = env.DATABASE_POOL_URL?.trim();
  if (explicit) return explicit;
  const url = env.DATABASE_URL?.trim();
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.hostname.endsWith('.pooler.supabase.com') && (u.port === '' || u.port === '5432')) {
      u.port = '6543';
      return u.toString();
    }
  } catch {
    // not a URL we understand: leave it alone and let the driver report it
  }
  return url;
}
