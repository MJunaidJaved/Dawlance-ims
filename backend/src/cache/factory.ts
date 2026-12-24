import type { BackendConfig } from '../config/index.js';
import { ReadCache } from './readCache.js';
import { UpstashClient } from './upstash.client.js';

/** Redis is used only when explicitly enabled AND fully configured. Otherwise: no cache, plain Postgres. */
export function createReadCache(cfg: Pick<BackendConfig, 'CACHE_ENABLED' | 'UPSTASH_REDIS_REST_URL' | 'UPSTASH_REDIS_REST_TOKEN'>): ReadCache {
  if (cfg.CACHE_ENABLED && cfg.UPSTASH_REDIS_REST_URL && cfg.UPSTASH_REDIS_REST_TOKEN) {
    return new ReadCache(new UpstashClient(cfg.UPSTASH_REDIS_REST_URL, cfg.UPSTASH_REDIS_REST_TOKEN));
  }
  return new ReadCache(null);
}
