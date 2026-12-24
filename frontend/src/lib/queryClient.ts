import { QueryClient } from '@tanstack/react-query';

/** HTTP status the API layer put on a thrown error, if it is one of ours. */
function statusOf(error: unknown): number | undefined {
  const e = error as { status?: number; statusCode?: number } | null;
  return e?.status ?? e?.statusCode;
}

/**
 * A request the server answered with 4xx (not found, no permission, invalid input) will give the same answer
 * again, so it is not retried. Dropped connections and 5xx are retried twice with growing delays.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const status = statusOf(error);
  if (status !== undefined && status >= 400 && status < 500) return false;
  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: shouldRetry,
      // Fresh data when the user comes back to the tab; only refetches what is already stale.
      refetchOnWindowFocus: true,
      // The desktop app talks to the backend on this same PC. `navigator.onLine` reflects the internet,
      // not that backend, so the default ('online') would freeze every screen whenever the shop is offline.
      networkMode: 'always',
    },
    mutations: { networkMode: 'always' },
  },
});
