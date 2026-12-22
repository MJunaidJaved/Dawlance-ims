import { useAuth } from './useAuth.js';

export function usePermission(permission: string): boolean {
  const { user } = useAuth();
  if (!user) return false;
  return user.permissions.includes(permission);
}
