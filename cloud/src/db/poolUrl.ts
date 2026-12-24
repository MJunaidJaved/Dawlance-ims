/**
 * Which database address the running server should use. Supabase's session pooler (port 5432) allows only 15 clients in
 * total; the transaction pooler (port 6543) shares connections between clients. An explicit DATABASE_POOL_URL wins, a
 * Supabase pooler address on the session port is switched to the transaction port, anything else is used as given.
 * (Same rule as backend/src/db/poolUrl.ts; the two workspaces cannot import each other.)
 */
export function runtimeDatabaseUrl(databaseUrl: string, poolUrl: string | undefined): string {
  const explicit = poolUrl?.trim();
  if (explicit) return explicit;
  try {
    const u = new URL(databaseUrl);
    if (u.hostname.endsWith('.pooler.supabase.com') && (u.port === '' || u.port === '5432')) {
      u.port = '6543';
      return u.toString();
    }
  } catch {
    // not a URL we understand: use it as it is
  }
  return databaseUrl;
}
