import styles from './Spinner.module.css';

interface SpinnerProps { size?: 'sm' | 'default' | 'lg'; }

export function Spinner({ size = 'default' }: SpinnerProps) {
  return <span className={`${styles.spinner} ${size !== 'default' ? styles[size] : ''}`} role="status" aria-label="Loading" />;
}
