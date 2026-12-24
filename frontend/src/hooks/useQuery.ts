import { useQuery as useTanstackQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './useApi.js';

const STALE_TIMES: [string, number][] = [
  ['categories', 5 * 60_000],
  ['plan-templates', 5 * 60_000],
  ['products', 2 * 60_000],
  ['customers', 60_000],
  ['inventory', 90_000],
  ['dashboard/summary', 30_000],
  ['dashboard/today', 30_000],
  ['dashboard/upcoming', 60_000],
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

export function useQuery<T>(path: string | null, ttlMs?: number): QueryResult<T> {
  const api = useApi();
  const qc = useQueryClient();
  const key = path ? pathToKey(path) : ['__disabled__'];

  const { data, isLoading, error } = useTanstackQuery<T>({
    queryKey: key,
    queryFn: () => api.get<T>(path!),
    enabled: path != null,
    staleTime: ttlMs ?? (path ? resolveStaleTime(path) : 60_000),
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
