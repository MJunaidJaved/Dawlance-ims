import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth.js';
import { ROUTES } from '@/utils/constants.js';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to={ROUTES.LOGIN} replace />;
  return <>{children}</>;
}
