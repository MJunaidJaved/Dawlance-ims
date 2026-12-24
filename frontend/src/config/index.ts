/* Central configuration — no hardcoded labels or colors in components. */

export interface NavItem {
  key: string;
  label: string;
  shortcut: string; // e.g. "Alt+D"
  permission?: string;
  children: NavChild[];
}

export interface NavChild {
  key: string;
  label: string;
  path: string;
  permission?: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard', label: 'Dashboard', shortcut: 'Alt+D',
    children: [
      { key: 'dashboard', label: 'Dashboard', path: '/dashboard' },
    ],
  },
  {
    key: 'catalog', label: 'Catalog', shortcut: 'Alt+C',
    children: [
      { key: 'products',   label: 'Products',   path: '/products' },
      { key: 'categories', label: 'Categories', path: '/categories' },
      { key: 'suppliers',  label: 'Suppliers',  path: '/suppliers' },
    ],
  },
  {
    key: 'inventory', label: 'Inventory', shortcut: 'Alt+I',
    children: [
      { key: 'stock',     label: 'Stock Overview',  path: '/stock' },
      { key: 'stock-history', label: 'Stock History', path: '/stock/history' },
      { key: 'purchases', label: 'Purchases',        path: '/purchases' },
      { key: 'transfers', label: 'Transfers',        path: '/transfers' },
    ],
  },
  {
    key: 'customers', label: 'Customers', shortcut: 'Alt+U',
    children: [
      { key: 'customers', label: 'All Customers', path: '/customers' },
    ],
  },
  {
    key: 'sales', label: 'Sales', shortcut: 'Alt+S',
    children: [
      { key: 'sales-pos',     label: 'Point of Sale',  path: '/' },
      { key: 'sales-history', label: 'Sales History',  path: '/sales/history' },
      { key: 'sales-returns', label: 'Returns',        path: '/sales/returns' },
    ],
  },
  {
    key: 'payments', label: 'Payments', shortcut: 'Alt+P',
    children: [
      { key: 'payments', label: 'Payments',          path: '/payments' },
      { key: 'plans',    label: 'Installment Plans', path: '/plans' },
    ],
  },
  {
    key: 'reports', label: 'Reports', shortcut: 'Alt+R',
    children: [
      { key: 'reports',     label: 'Reports',      path: '/reports' },
      { key: 'expenses',    label: 'Expenses',     path: '/expenses' },
      { key: 'day-closing', label: 'Day Closing',  path: '/day-closing', permission: 'closing.create' },
      { key: 'import',      label: 'Data Import',  path: '/import',      permission: 'import.create' },
      { key: 'sync',        label: 'Sync Status',  path: '/sync' },
    ],
  },
  {
    key: 'settings', label: 'Settings', shortcut: 'Alt+T',
    permission: 'settings.read',
    children: [
      { key: 'settings', label: 'Settings', path: '/settings' },
    ],
  },
];

export interface StatusConfig {
  label: string;
  color: 'success' | 'warning' | 'error' | 'info' | 'default';
}

export const STATUS_CONFIG: Record<string, StatusConfig> = {
  paid:       { label: 'Paid',       color: 'success' },
  verified:   { label: 'Verified',   color: 'success' },
  active:     { label: 'Active',     color: 'success' },
  completed:  { label: 'Completed',  color: 'success' },
  pending:    { label: 'Pending',    color: 'warning' },
  partial:    { label: 'Partial',    color: 'warning' },
  low_stock:  { label: 'Low Stock',  color: 'warning' },
  overdue:    { label: 'Overdue',    color: 'error' },
  rejected:   { label: 'Rejected',   color: 'error' },
  revoked:    { label: 'Revoked',    color: 'error' },
  out_of_stock: { label: 'Out of Stock', color: 'error' },
  draft:      { label: 'Draft',      color: 'default' },
  inactive:   { label: 'Inactive',   color: 'default' },
  info:       { label: 'Info',       color: 'info' },
};

export const SALE_TYPE_LABELS: Record<string, string> = {
  cash:         'Cash Sale',
  credit:       'Udhaar Sale',
  installment:  'Qist Sale',
};

export const DEFAULT_PAGE_SIZE = 50;

export const DATE_FORMAT_DEFAULT = 'DD MMM YYYY';

export const CURRENCY_SYMBOL_DEFAULT = 'Rs.';

export const LOW_STOCK_THRESHOLD_DEFAULT = 5;
