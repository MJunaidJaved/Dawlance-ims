import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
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

const NAV_ICONS: Record<string, string> = {
  dashboard: '\u2302', catalog: '\u25A6', inventory: '\u2692',
  customers: '\u263A', sales: '\u26BF', payments: '\u2B50',
  reports: '\u2637', settings: '\u2699',
};

interface MenuBarProps { online?: boolean; }

export function MenuBar({ online = true }: MenuBarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const time = useClock();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenKey(null);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => { setDrawerOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (drawerOpen) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = '';
    return () => { document.body.style.overflow = ''; };
  }, [drawerOpen]);

  function go(path: string) {
    navigate(path);
    setOpenKey(null);
    setDrawerOpen(false);
  }

  const visibleItems = NAV_ITEMS.filter(n => !n.permission || user?.permissions?.includes(n.permission));

  const currentLabel = (() => {
    for (const nav of visibleItems) {
      for (const child of nav.children) {
        if (child.path === location.pathname || (child.path === '/' && location.pathname === '/')) {
          return child.label;
        }
      }
    }
    return 'Dawlance IMS';
  })();

  return (
    <>
      {/* Desktop menu bar */}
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

      {/* Mobile header bar */}
      <div className={styles.mobileHeader}>
        <button className={styles.hamburger} onClick={() => setDrawerOpen(v => !v)} aria-label="Menu">
          <span className={`${styles.hamburgerBar} ${drawerOpen ? styles.hamburgerOpen : ''}`} />
          <span className={`${styles.hamburgerBar} ${drawerOpen ? styles.hamburgerOpen : ''}`} />
          <span className={`${styles.hamburgerBar} ${drawerOpen ? styles.hamburgerOpen : ''}`} />
        </button>
        <span className={styles.mobileTitle}>{currentLabel}</span>
        <div className={styles.mobileRight}>
          <span className={`${styles.syncDot} ${online ? '' : styles.offline}`} />
        </div>
      </div>

      {/* Mobile drawer */}
      {drawerOpen && <div className={styles.drawerBackdrop} onClick={() => setDrawerOpen(false)} />}
      <div className={`${styles.drawer} ${drawerOpen ? styles.drawerOpen : ''}`}>
        <div className={styles.drawerHeader}>
          <span className={styles.drawerBrand}>Dawlance IMS</span>
          <button className={styles.drawerClose} onClick={() => setDrawerOpen(false)} aria-label="Close menu">&times;</button>
        </div>
        <nav className={styles.drawerNav}>
          {visibleItems.map(nav => (
            <div key={nav.key} className={styles.drawerGroup}>
              <button
                className={styles.drawerGroupBtn}
                onClick={() => {
                  if (nav.children.length === 1) { go(nav.children[0].path); return; }
                  setExpandedGroup(expandedGroup === nav.key ? null : nav.key);
                }}
              >
                <span className={styles.drawerIcon}>{NAV_ICONS[nav.key] ?? '\u25CF'}</span>
                <span className={styles.drawerGroupLabel}>{nav.label}</span>
                {nav.children.length > 1 && (
                  <span className={`${styles.drawerChevron} ${expandedGroup === nav.key ? styles.drawerChevronOpen : ''}`}>&#x203A;</span>
                )}
              </button>
              {nav.children.length > 1 && expandedGroup === nav.key && (
                <div className={styles.drawerChildren}>
                  {nav.children.map(child => (
                    <button
                      key={child.key}
                      className={`${styles.drawerChild} ${child.path === location.pathname ? styles.drawerChildActive : ''}`}
                      onClick={() => go(child.path)}
                    >
                      {child.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
        <div className={styles.drawerFooter}>
          <span className={`${styles.syncDot} ${online ? '' : styles.offline}`} />
          <span className={styles.drawerFooterText}>{online ? 'Online' : 'Offline'}</span>
          <span className={styles.drawerFooterText}>{formatClock(time)}</span>
        </div>
      </div>
    </>
  );
}
