import type { ReactNode, SelectHTMLAttributes } from 'react';
import styles from './Select.module.css';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  inline?: boolean;
  children: ReactNode;
}

export function Select({ label, error, inline, className, children, ...rest }: SelectProps) {
  if (inline && label) {
    return (
      <div className={`${styles.fieldRow} ${error ? styles.error : ''}`}>
        <span className={styles.labelInline}>{label}</span>
        <select className={`${styles.select} ${className ?? ''}`} {...rest}>{children}</select>
        {error && <span className={styles.errorMsg}>{error}</span>}
      </div>
    );
  }

  return (
    <div className={`${styles.field} ${error ? styles.error : ''}`}>
      {label && <label className={styles.label}>{label}</label>}
      <select className={`${styles.select} ${className ?? ''}`} {...rest}>{children}</select>
      {error && <span className={styles.errorMsg}>{error}</span>}
    </div>
  );
}
