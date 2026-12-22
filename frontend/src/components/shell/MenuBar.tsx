import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { NAV_ITEMS } from '@/config/index.js';
import { useAuth } from '@/hooks/useAuth.js';
import styles from './MenuBar.module.css';

function useClock() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return time;
}

function formatClock(d: Date) {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 || 12;
  const mm = String(m).padStart(2, '0');
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()} ${hh}:${mm} ${ampm}`;
}

interface MenuBarProps { online?: boolean; }

export function MenuBar({ online = true }: MenuBarProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const time = useClock();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenKey(null);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function go(path: string) {
    navigate(path);
    setOpenKey(null);
  }

  const visibleItems = NAV_ITEMS.filter(n => !n.permission || user?.permissions?.includes(n.permission));

  return (
    <div className={styles.menubar} ref={ref}>
      <div className={styles.items}>
        {visibleItems.map(nav => (
          <div key={nav.key} style={{ position: 'relative' }}>
            <button
              className={`${styles.item} ${openKey === nav.key ? styles.open : ''}`}
              onClick={() => setOpenKey(openKey === nav.key ? null : nav.key)}
              title={nav.shortcut}
            >
              {nav.label}
            </button>
            {openKey === nav.key && (
              <div className={styles.dropdown}>
                {nav.children.map(child => (
                  <button key={child.key} className={styles.dropItem} onClick={() => go(child.path)}>
                    {child.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className={styles.right}>
        <span className={`${styles.syncDot} ${online ? '' : styles.offline}`} />
        <span>{online ? 'Online' : 'Offline'}</span>
        <span className={styles.clock}>{formatClock(time)}</span>
      </div>
    </div>
  );
}
