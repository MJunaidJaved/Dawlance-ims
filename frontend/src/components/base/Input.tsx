import type { InputHTMLAttributes } from 'react';
import styles from './Input.module.css';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  inline?: boolean;
}

export function Input({ label, error, inline, className, ...rest }: InputProps) {
  if (inline && label) {
    return (
      <div className={`${styles.fieldRow} ${error ? styles.error : ''}`}>
        <span className={styles.labelInline}>{label}</span>
        <input className={`${styles.input} ${className ?? ''}`} {...rest} />
        {error && <span className={styles.errorMsg}>{error}</span>}
      </div>
    );
  }

  return (
    <div className={`${styles.field} ${error ? styles.error : ''}`}>
      {label && <label className={styles.label}>{label}</label>}
      <input className={`${styles.input} ${className ?? ''}`} {...rest} />
      {error && <span className={styles.errorMsg}>{error}</span>}
    </div>
  );
}
