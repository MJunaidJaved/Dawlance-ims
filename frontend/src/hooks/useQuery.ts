import { useState, useEffect, useCallback, useRef } from 'react';
import { useApi } from './useApi.js';
import { queryCache, defaultTtl } from './queryCache.js';

interface QueryResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useQuery<T>(path: string | null, ttlMs?: number): QueryResult<T> {
  const api = useApi();

  // Seed from cache immediately — no loading flash if data is fresh
  const cached = path ? queryCache.get<T>(path) : null;

  const [data, setData] = useState<T | null>(cached);
  const [loading, setLoading] = useState(path != null && cached == null);
  const [error, setError] = useState<string | null>(null);

  // Keep stable refs so fetchData doesn't re-create on every render
  const pathRef = useRef(path);
  const ttlRef = useRef(ttlMs);
  pathRef.current = path;
  ttlRef.current = ttlMs;

  const fetchData = useCallback(() => {
    const p = pathRef.current;
    if (p == null) return;

    // Serve from cache without showing loading if fresh
    const hit = queryCache.get<T>(p);
    if (hit != null) {
      setData(hit);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    api.get<T>(p)
      .then(result => {
        const ttl = ttlRef.current ?? defaultTtl(p);
        queryCache.set(p, result, ttl);
        setData(result);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Request failed');
      })
      .finally(() => setLoading(false));
  }, [api]);

  useEffect(() => {
    if (path == null) {
      setData(null);
      setLoading(false);
      return;
    }

    // If path changed, re-seed from new cache key
    const hit = queryCache.get<T>(path);
    if (hit != null) {
      setData(hit);
      setLoading(false);
      setError(null);
      return;
    }

    setData(null);
    setLoading(true);
    setError(null);

    api.get<T>(path)
      .then(result => {
        const ttl = ttlMs ?? defaultTtl(path);
        queryCache.set(path, result, ttl);
        setData(result);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Request failed');
      })
      .finally(() => setLoading(false));
  // path changes drive refetches; api is stable
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const refetch = useCallback(() => {
    const p = pathRef.current;
    if (p) queryCache.invalidate(p);
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch };
}
