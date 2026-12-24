import { useQuery as useTanstackQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './useApi.js';

const STALE_TIMES: [string, number][] = [
  ['categories', 5 * 60_000],
  ['plan-templates', 5 * 60_000],
  ['products', 2 * 60_000],
  ['customers', 60_000],
  ['inventory', 90_000],
  ['dashboard/', 30_000],
  ['analytics/', 30_000],
];

function resolveStaleTime(path: string): number {
  for (const [prefix, ms] of STALE_TIMES) {
    if (path.includes(prefix)) return ms;
  }
  return 60_000;
}

export function pathToKey(path: string): string[] {
  return path.replace(/^\/api\//, '').split('/').filter(Boolean);
}

interface QueryResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * `ttlMs`: how long a result counts as fresh. `pollMs`: re-read this often while the screen is visible, for
 * figures that other devices change (the web dashboard picks up what the shop PC syncs).
 */
export function useQuery<T>(path: string | null, ttlMs?: number, pollMs?: number): QueryResult<T> {
  const api = useApi();
  const qc = useQueryClient();
  const key = path ? pathToKey(path) : ['__disabled__'];

  const { data, isLoading, error } = useTanstackQuery<T>({
    queryKey: key,
    queryFn: () => api.get<T>(path!),
    enabled: path != null,
    staleTime: ttlMs ?? (path ? resolveStaleTime(path) : 60_000),
    refetchInterval: pollMs ?? false,
    refetchIntervalInBackground: false,
  });

  const refetch = () => {
    if (path) qc.invalidateQueries({ queryKey: key });
  };

  return {
    data: data ?? null,
    loading: isLoading,
    error: error ? (error instanceof Error ? error.message : 'Request failed') : null,
    refetch,
  };
}
