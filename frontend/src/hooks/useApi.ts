import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from './useAuth.js';
import { useToast } from './useToast.js';
import { getApiBase, ROUTES } from '@/utils/constants.js';
import type { ApiError } from '@/types/index.js';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function useApi() {
  const { token, logout, deviceId } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const request = useCallback(
    async <T>(method: Method, path: string, body?: unknown): Promise<T> => {
      const isFormData = body instanceof FormData;
      const headers: Record<string, string> = {};
      if (!isFormData) headers['Content-Type'] = 'application/json';
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (deviceId) headers['X-Device-Id'] = deviceId;

      const res = await fetch(`${getApiBase()}${path}`, {
        method,
        headers,
        body: body != null ? (isFormData ? body : JSON.stringify(body)) : undefined,
      });

      if (res.status === 401) {
        logout();
        navigate(ROUTES.LOGIN);
        throw new Error('Unauthorized');
      }

      const json = await res.json() as { data?: T; error?: ApiError };

      if (!res.ok) {
        const err = json.error;
        if (res.status === 403) {
          addToast('error', "You don't have permission");
        } else if (res.status === 409) {
          addToast('error', err?.message ?? 'Conflict');
        } else if (res.status === 422) {
          // Let caller handle validation errors
        } else if (res.status === 423) {
          addToast('error', 'Device offline limit exceeded');
        } else if (res.status >= 500) {
          addToast('error', err?.message ?? 'Request failed — check your connection');
        }
        throw Object.assign(err ?? new Error('Request failed'), { status: res.status });
      }

      // A successful write can change dashboard totals, stock, balances and reports on other screens.
      // Mark every cached read stale; screens that are open refetch right away.
      if (method !== 'GET') void queryClient.invalidateQueries();

      return json.data as T;
    },
    [token, deviceId, logout, navigate, addToast, queryClient],
  );

  return useMemo(() => ({
    get: <T>(path: string) => request<T>('GET', path),
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
    put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
    patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
    del: <T>(path: string) => request<T>('DELETE', path),
  }), [request]);
}
