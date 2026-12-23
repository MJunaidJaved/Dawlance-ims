import { useState, useCallback } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth.js';
import { ROUTES } from '@/utils/constants.js';
import { Header } from './Header.js';
import { Sidebar } from './Sidebar.js';
import styles from './AppShell.module.css';

export function AppShell() {
  const { isAuthenticated } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const toggleSidebar = useCallback(() => setSidebarOpen(v => !v), []);

  // Close sidebar on route change (mobile)
  useState(() => { setSidebarOpen(false); });

  if (!isAuthenticated) return <Navigate to={ROUTES.LOGIN} replace />;
  return (
    <>
      <Sidebar mobileOpen={sidebarOpen} onClose={closeSidebar} />
      <Header onMenuToggle={toggleSidebar} />
      <main className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
