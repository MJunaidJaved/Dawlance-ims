import { useAuth } from '@/hooks/useAuth.js';
import styles from './Header.module.css';

export function Header() {
  const { user } = useAuth();
  const initials = user
    ? user.full_name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
    : '??';

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <div className={styles.branchBadge}>
          B1 &mdash; Main Branch
        </div>
      </div>
      <div className={styles.right}>
        <div className={styles.syncIndicator}>
          <span className={styles.syncDot} />
          Online
        </div>
        <div className={styles.user}>
          <div className={styles.avatar}>{initials}</div>
          <span>{user?.full_name ?? 'Guest'}</span>
        </div>
      </div>
    </header>
  );
}
