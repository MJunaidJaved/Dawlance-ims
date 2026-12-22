import type { CSSProperties } from 'react';
import { STATUS_CONFIG } from '@/config/index.js';
import styles from './Badge.module.css';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'default';

interface BadgeProps {
  variant?: BadgeVariant;
  status?: string;   // key from STATUS_CONFIG — resolves variant + label automatically
  children?: string;
  style?: CSSProperties;
}

export function Badge({ variant, status, children, style }: BadgeProps) {
  let resolvedVariant: BadgeVariant = variant ?? 'default';
  let label = children ?? '';

  if (status) {
    const cfg = STATUS_CONFIG[status];
    if (cfg) {
      resolvedVariant = cfg.color === 'success' ? 'success'
        : cfg.color === 'warning' ? 'warning'
        : cfg.color === 'error' ? 'error'
        : cfg.color === 'info' ? 'info'
        : 'default';
      label = children ?? cfg.label;
    }
  }

  return (
    <span className={`${styles.badge} ${styles[resolvedVariant]}`} style={style}>
      <span className={styles.dot} />
      {label}
    </span>
  );
}
