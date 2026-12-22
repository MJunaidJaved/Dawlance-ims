import { NavLink } from 'react-router-dom';
import styles from './Sidebar.module.css';

interface NavItem {
  label: string;
  to: string;
  icon: string;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

const sections: NavSection[] = [
  {
    label: 'Main',
    items: [
      { label: 'Dashboard', to: '/', icon: '⌂' },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { label: 'Products', to: '/products', icon: '▣' },
      { label: 'Categories', to: '/categories', icon: '☰' },
      { label: 'Suppliers', to: '/suppliers', icon: '✆' },
      { label: 'Purchases', to: '/purchases', icon: '↓' },
      { label: 'Stock', to: '/stock', icon: '◫' },
      { label: 'Transfers', to: '/transfers', icon: '⇄' },
    ],
  },
  {
    label: 'Sales & Credit',
    items: [
      { label: 'Customers', to: '/customers', icon: '☺' },
      { label: 'Sales', to: '/sales', icon: '☆' },
      { label: 'Plans', to: '/plans', icon: '☷' },
      { label: 'Payments', to: '/payments', icon: '₨' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { label: 'Day Closing', to: '/day-closing', icon: '✔' },
      { label: 'Reports', to: '/reports', icon: '⚑' },
      { label: 'Data Import', to: '/import', icon: '⤒' },
      { label: 'Sync Status', to: '/sync', icon: '↻' },
      { label: 'Settings', to: '/settings', icon: '⚙' },
    ],
  },
];

export function Sidebar() {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <div className={styles.brandIcon}>D</div>
        <span className={styles.brandName}>Dawlance IMS</span>
      </div>
      <nav className={styles.nav}>
        {sections.map((section) => (
          <div key={section.label} className={styles.section}>
            <div className={styles.sectionLabel}>{section.label}</div>
            {section.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `${styles.link} ${isActive ? styles.linkActive : ''}`
                }
                end={item.to === '/'}
              >
                <span className={styles.linkIcon}>{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className={styles.footer}>v0.1.0</div>
    </aside>
  );
}
