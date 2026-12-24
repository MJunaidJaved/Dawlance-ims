import { useMutation as useTanstackMutation, useQueryClient } from '@tanstack/react-query';
import { useApi } from './useApi.js';
import { pathToKey } from './useQuery.js';

type Method = 'post' | 'put' | 'patch' | 'del';

interface MutationOpts {
  invalidate?: string[];
}

interface MutationResult<T> {
  mutate: (body?: unknown) => Promise<T | undefined>;
  loading: boolean;
  error: string | null;
}

export function useMutation<T>(method: Method, path: string, opts?: MutationOpts): MutationResult<T> {
  const api = useApi();
  const qc = useQueryClient();

  const mutation = useTanstackMutation<T, Error, unknown>({
    mutationFn: async (body?: unknown) => {
      const fn = api[method] as (p: string, b?: unknown) => Promise<T>;
      return fn(path, body);
    },
    onSuccess: () => {
      if (opts?.invalidate) {
        for (const prefix of opts.invalidate) {
          qc.invalidateQueries({ queryKey: pathToKey(prefix) });
        }
      }
    },
  });

  const mutate = async (body?: unknown): Promise<T | undefined> => {
    try {
      return await mutation.mutateAsync(body);
    } catch {
      return undefined;
    }
  };

  return {
    mutate,
    loading: mutation.isPending,
    error: mutation.error?.message ?? null,
  };
}
