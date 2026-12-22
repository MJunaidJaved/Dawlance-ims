import styles from './EmptyState.module.css';

interface EmptyStateProps { message?: string; icon?: string; }

export function EmptyState({ message = 'No records found', icon = '📋' }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      <span className={styles.icon}>{icon}</span>
      <span className={styles.msg}>{message}</span>
    </div>
  );
}
