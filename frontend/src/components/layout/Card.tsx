import type { CSSProperties, ReactNode } from 'react';
import styles from './Card.module.css';

interface CardProps {
  title?: string;
  noPadding?: boolean;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function Card({ title, noPadding, children, className, style }: CardProps) {
  return (
    <div className={`${styles.card} ${className ?? ''}`} style={style}>
      {title && <div className={styles.header}>{title}</div>}
      <div className={`${styles.body} ${noPadding ? styles.noPad : ''}`}>
        {children}
      </div>
    </div>
  );
}
