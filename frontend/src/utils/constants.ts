let _apiBase: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3420';

export function getApiBase(): string { return _apiBase; }
export function setApiBase(url: string): void { _apiBase = url; }

export const ROUTES = {
  LOGIN: '/login',
  SALES_POS: '/',
  DASHBOARD: '/dashboard',
  PRODUCTS: '/products',
  CATEGORIES: '/categories',
  SUPPLIERS: '/suppliers',
  PURCHASES: '/purchases',
  STOCK: '/stock',
  TRANSFERS: '/transfers',
  CUSTOMERS: '/customers',
  SALES: '/sales/history',
  PLANS: '/plans',
  PAYMENTS: '/payments',
  DAY_CLOSING: '/day-closing',
  REPORTS: '/reports',
  IMPORT: '/import',
  SYNC: '/sync',
  SETTINGS: '/settings',
} as const;

export const SALE_TYPES = ['cash', 'credit', 'installment'] as const;

export const PAYMENT_METHODS = ['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'cheque'] as const;

export const PAYMENT_PURPOSES = ['credit', 'installment', 'advance'] as const;
