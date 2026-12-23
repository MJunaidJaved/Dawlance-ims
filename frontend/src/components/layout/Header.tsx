import { useAuth } from '@/hooks/useAuth.js';
import styles from './Header.module.css';

interface HeaderProps {
  onMenuToggle: () => void;
}

export function Header({ onMenuToggle }: HeaderProps) {
  const { user } = useAuth();
  const initials = user
    ? user.full_name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
    : '??';

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <button className={styles.hamburger} onClick={onMenuToggle} aria-label="Open menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round">
            <path d="M3 6h18M3 12h18M3 18h18" />
          </svg>
        </button>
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
          <span className={styles.userName}>{user?.full_name ?? 'Guest'}</span>
        </div>
      </div>
    </header>
  );
}
