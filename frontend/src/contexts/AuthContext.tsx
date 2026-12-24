import { createContext, useState, useCallback, type ReactNode } from 'react';
import type { User, AuthState } from '@/types/index.js';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  deviceId: string | null;
  branchId: string | null;
  login: (user: User, token: string, deviceId: string, branchId: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

import { queryClient } from '@/lib/queryClient.js';

const STORAGE_KEY = 'dawlance_auth';
const INITIAL: AuthState = { user: null, token: null, deviceId: null, branchId: null };

function loadFromStorage(): AuthState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL;
    return JSON.parse(raw) as AuthState;
  } catch {
    return INITIAL;
  }
}

export const AuthContext = createContext<AuthContextValue>({
  ...INITIAL,
  login: () => {},
  logout: () => {},
  isAuthenticated: false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(loadFromStorage);

  const login = useCallback((user: User, token: string, deviceId: string, branchId: string) => {
    const next: AuthState = { user, token, deviceId, branchId };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setState(next);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setState(INITIAL);
    queryClient.clear();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        logout,
        isAuthenticated: state.user != null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
