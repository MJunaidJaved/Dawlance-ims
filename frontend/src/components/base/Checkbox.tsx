import type { InputHTMLAttributes } from 'react';
import styles from './Checkbox.module.css';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
}

export function Checkbox({ label, ...rest }: CheckboxProps) {
  return (
    <label className={styles.field}>
      <input type="checkbox" className={styles.input} {...rest} />
      {label && <span>{label}</span>}
    </label>
  );
}
