import styles from './SkeletonCard.module.css';

interface SkeletonCardProps {
  showFooter?: boolean;
}

export function SkeletonCard({ showFooter = false }: SkeletonCardProps) {
  return (
    <div className={styles.card}>
      <div className={`${styles.shimmer} ${styles.label}`} />
      <div className={`${styles.shimmer} ${styles.value}`} />
      {showFooter && <div className={`${styles.shimmer} ${styles.footer}`} />}
    </div>
  );
}
