interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
  ttlMs: number;
}

const store = new Map<string, CacheEntry<unknown>>();

export const queryCache = {
  get<T>(key: string): T | null {
    const entry = store.get(key) as CacheEntry<T> | undefined;
    if (!entry) return null;
    if (Date.now() - entry.fetchedAt > entry.ttlMs) {
      store.delete(key);
      return null;
    }
    return entry.data;
  },

  set<T>(key: string, data: T, ttlMs: number): void {
    store.set(key, { data, fetchedAt: Date.now(), ttlMs });
  },

  invalidate(key: string): void {
    store.delete(key);
  },

  invalidatePrefix(prefix: string): void {
    for (const k of store.keys()) {
      if (k.startsWith(prefix)) store.delete(k);
    }
  },

  clear(): void {
    store.clear();
  },
};

// Default TTLs per path prefix (ms)
export function defaultTtl(path: string): number {
  if (path.startsWith('/api/categories')) return 5 * 60_000;         // 5 min — rarely changes
  if (path.startsWith('/api/products')) return 2 * 60_000;           // 2 min
  if (path.startsWith('/api/plan-templates')) return 5 * 60_000;     // 5 min
  if (path.startsWith('/api/dashboard/summary')) return 30_000;      // 30 s
  if (path.startsWith('/api/dashboard/today-sales')) return 30_000;  // 30 s
  if (path.startsWith('/api/dashboard/upcoming-dues')) return 60_000; // 1 min
  if (path.startsWith('/api/customers')) return 60_000;              // 1 min
  if (path.startsWith('/api/inventory')) return 90_000;              // 90 s
  return 60_000; // 1 min default
}
