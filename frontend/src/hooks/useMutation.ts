import { useState, useCallback } from 'react';
import { useApi } from './useApi.js';

type Method = 'post' | 'put' | 'patch' | 'del';

interface MutationResult<T> {
  mutate: (body?: unknown) => Promise<T | undefined>;
  loading: boolean;
  error: string | null;
}

export function useMutation<T>(method: Method, path: string): MutationResult<T> {
  const api = useApi();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(
    async (body?: unknown): Promise<T | undefined> => {
      setLoading(true);
      setError(null);
      try {
        const fn = api[method] as (p: string, b?: unknown) => Promise<T>;
        return await fn(path, body);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Request failed';
        setError(msg);
        return undefined;
      } finally {
        setLoading(false);
      }
    },
    [api, method, path],
  );

  return { mutate, loading, error };
}
