import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth.js';
import { ROUTES } from '@/utils/constants.js';
import { Header } from './Header.js';
import { Sidebar } from './Sidebar.js';
import styles from './AppShell.module.css';

export function AppShell() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to={ROUTES.LOGIN} replace />;
  return (
    <>
      <Sidebar />
      <Header />
      <main className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
