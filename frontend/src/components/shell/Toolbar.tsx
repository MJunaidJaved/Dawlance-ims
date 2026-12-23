import type { ReactNode } from 'react';
import styles from './Toolbar.module.css';

export interface ToolbarAction {
  label: string;
  icon?: string;
  primary?: boolean;
  accent?: boolean;
  disabled?: boolean;
  mobileHidden?: boolean;
  onClick: () => void;
}

interface ToolbarProps {
  actions?: ToolbarAction[];
  search?: string;
  onSearch?: (v: string) => void;
  searchPlaceholder?: string;
  extra?: ReactNode;
}

export function Toolbar({ actions = [], search, onSearch, searchPlaceholder = 'Search... (Ctrl+F)', extra }: ToolbarProps) {
  return (
    <div className={styles.toolbar}>
      {actions.map((a, i) => (
        <button
          key={i}
          className={`${styles.btn} ${a.accent ? styles.btnAccent : a.primary ? styles.btnPrimary : ''} ${a.mobileHidden ? styles.mobileHidden : ''}`}
          disabled={a.disabled}
          onClick={a.onClick}
          title={a.label}
        >
          {a.icon && <span>{a.icon}</span>}
          {a.label}
        </button>
      ))}
      {extra}
      <div className={styles.spacer} />
      {onSearch !== undefined && (
        <div className={styles.search}>
          <span className={styles.searchIcon}>&#x2315;</span>
          <input
            type="text"
            className={styles.searchInput}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder ?? 'Search'}
            value={search ?? ''}
            onChange={e => onSearch(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
