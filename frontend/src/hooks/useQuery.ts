import { useQuery as useTanstackQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './useApi.js';
import { defaultTtl } from './queryCache.js';

interface QueryResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useQuery<T>(path: string | null, ttlMs?: number): QueryResult<T> {
  const api = useApi();
  const qc = useQueryClient();
  const staleTime = ttlMs ?? (path ? defaultTtl(path) : 60_000);

  const { data, isLoading, error, refetch: tanstackRefetch } = useTanstackQuery<T>({
    queryKey: [path],
    queryFn: () => api.get<T>(path!),
    enabled: path != null,
    staleTime,
  });

  const refetch = () => {
    if (path) {
      qc.invalidateQueries({ queryKey: [path] });
    }
    tanstackRefetch();
  };

  return {
    data: data ?? null,
    loading: isLoading,
    error: error ? (error instanceof Error ? error.message : 'Request failed') : null,
    refetch,
  };
}
