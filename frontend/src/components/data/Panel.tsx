import type { ReactNode } from 'react';
import styles from './Panel.module.css';

export function Panel({ title, right, children, pad = true }: { title: string; right?: ReactNode; children: ReactNode; pad?: boolean }) {
  return (
    <section className={styles.panel}>
      <header className={styles.head}><h2 className={styles.title}>{title}</h2>{right && <div className={styles.right}>{right}</div>}</header>
      <div className={pad ? styles.body : styles.bodyFlush}>{children}</div>
    </section>
  );
}

export function Grid({ cols = 'auto', children, min = 280 }: { cols?: 'auto' | 2 | 3; children: ReactNode; min?: number }) {
  const template = cols === 'auto' ? `repeat(auto-fit, minmax(${min}px, 1fr))` : `repeat(${cols}, minmax(0, 1fr))`;
  return <div className={`${styles.grid} ${cols !== 'auto' ? styles.collapse : ''}`} style={{ gridTemplateColumns: template }}>{children}</div>;
}
