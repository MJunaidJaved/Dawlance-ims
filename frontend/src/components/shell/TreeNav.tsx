import { useState } from 'react';
import styles from './TreeNav.module.css';

export interface TreeGroup {
  key: string;
  label: string;
  items: TreeItem[];
}

export interface TreeItem {
  key: string;
  label: string;
}

interface TreeNavProps {
  groups: TreeGroup[];
  selected: string;
  onSelect: (key: string) => void;
  collapsed?: boolean;
}

export function TreeNav({ groups, selected, onSelect, collapsed }: TreeNavProps) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(groups.map(g => [g.key, true]))
  );

  function toggle(key: string) {
    setOpenGroups(prev => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className={`${styles.treenav} ${collapsed ? styles.collapsed : ''}`}>
      {groups.map(group => (
        <div key={group.key} className={styles.group}>
          <button className={styles.groupHeader} onClick={() => toggle(group.key)}>
            <span className={`${styles.arrow} ${openGroups[group.key] ? styles.open : ''}`}>▶</span>
            {group.label}
          </button>
          {openGroups[group.key] && group.items.map(item => (
            <button
              key={item.key}
              className={`${styles.item} ${selected === item.key ? styles.selected : ''}`}
              onClick={() => onSelect(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
