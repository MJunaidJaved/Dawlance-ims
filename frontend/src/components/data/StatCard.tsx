import type { ReactNode } from 'react';
import { SkeletonCard } from '@/components/base/SkeletonCard.js';
import styles from './StatCard.module.css';

interface StatCardProps {
  label: string;
  value?: ReactNode;
  footer?: ReactNode;
  accent?: 'default' | 'warning' | 'success' | 'primary';
  loading?: boolean;
}

export function StatCard({ label, value, footer, accent = 'default', loading = false }: StatCardProps) {
  if (loading) return <SkeletonCard showFooter={!!footer} />;

  const accentClass = accent === 'warning' ? styles.warning
    : accent === 'success' ? styles.success
    : accent === 'primary' ? styles.accent
    : '';

  return (
    <div className={styles.card}>
      <div className={styles.label}>{label}</div>
      <div className={`${styles.value} ${accentClass}`}>{value}</div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  );
}
