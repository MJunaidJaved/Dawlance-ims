import { formatMoney } from '@/utils/format.js';
import styles from './MoneyDisplay.module.css';

type MoneySize = 'sm' | 'md' | 'lg' | 'kpi';
type MoneyColor = 'default' | 'owed' | 'credit' | 'paid';

interface MoneyDisplayProps {
  amount: number;
  size?: MoneySize;
  color?: MoneyColor;
}

export function MoneyDisplay({ amount, size = 'md', color = 'default' }: MoneyDisplayProps) {
  const colorClass = color === 'owed' ? styles.negative
    : (color === 'credit' || color === 'paid') ? styles.credit
    : styles.positive;

  const sizeClass = size !== 'md' ? styles[size] : styles.md;

  return (
    <span className={`${styles.money} ${colorClass} ${sizeClass}`}>
      {formatMoney(amount)}
    </span>
  );
}
