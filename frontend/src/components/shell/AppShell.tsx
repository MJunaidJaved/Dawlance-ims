import { Outlet } from 'react-router-dom';
import { MenuBar } from './MenuBar.js';
import { StatusBar } from './StatusBar.js';
import { AuthGuard } from './AuthGuard.js';
import { ToastContainer } from '@/components/layout/ToastContainer.js';
import styles from './AppShell.module.css';

export function AppShell() {
  return (
    <AuthGuard>
      <div className={styles.shell}>
        <MenuBar />
        <div className={styles.content}>
          <Outlet />
        </div>
        <StatusBar />
        <ToastContainer />
      </div>
    </AuthGuard>
  );
}
