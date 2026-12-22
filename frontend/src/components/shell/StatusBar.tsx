import { useAuth } from '@/hooks/useAuth.js';
import styles from './StatusBar.module.css';

interface StatusBarProps {
  online?: boolean;
  pendingSync?: number;
  branchName?: string;
  deviceCode?: string;
}

export function StatusBar({ online = true, pendingSync = 0, branchName = 'Branch', deviceCode = 'PC-1' }: StatusBarProps) {
  const { user } = useAuth();

  return (
    <div className={styles.statusbar}>
      <div className={styles.section}>
        <span className={`${styles.dot} ${online ? '' : styles.offline}`} />
        <span>{online ? (pendingSync > 0 ? `Syncing (${pendingSync} pending)` : 'Connected') : `Offline${pendingSync > 0 ? ` (${pendingSync} pending)` : ''}`}</span>
      </div>
      <span className={styles.sep} />
      <div className={styles.section}>
        Branch: {branchName} | Device: {deviceCode}
      </div>
      <div className={styles.spacer} />
      <div className={styles.section}>
        {user ? `${user.full_name ?? user.username} (${user.role ?? 'User'})` : 'Not logged in'}
      </div>
    </div>
  );
}
