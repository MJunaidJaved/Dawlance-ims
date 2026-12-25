/**
 * The tables that travel between a shop PC and the cloud, mirrored from @dawlance/shared (syncTables.ts) because the
 * Vercel build cannot load the workspace package at run time. tests/web-sync-tables.test.ts proves the two stay identical.
 * Order is dependency order: parents before the rows that point at them.
 */
export const SYNCED_TABLES: readonly string[] = [
  'branches', 'roles', 'users', 'devices', 'categories', 'products', 'suppliers', 'customers', 'guarantors',
  'plan_templates', 'settings', 'payment_accounts', 'plan_template_scopes', 'product_plan_prices', 'purchases',
  'purchase_items', 'stock_units', 'stock_movements', 'stock_transfers', 'stock_transfer_items', 'sales', 'sale_items',
  'installment_plans', 'installment_schedule', 'balance_adjustments', 'payments', 'payment_verifications', 'sale_returns',
  'sale_return_items', 'repossessions', 'reversals', 'attachments', 'supplier_payments', 'day_closings', 'expenses', 'audit_log',
];

export const APPEND_ONLY_TABLES: readonly string[] = [
  'sales', 'sale_items', 'payments', 'payment_verifications', 'stock_movements', 'balance_adjustments',
  'sale_returns', 'sale_return_items', 'repossessions', 'reversals', 'audit_log',
];

export const isSynced = (t: string): boolean => SYNCED_TABLES.includes(t);
export const isAppendOnly = (t: string): boolean => APPEND_ONLY_TABLES.includes(t);
export const syncTableRank = (t: string): number => {
  const i = SYNCED_TABLES.indexOf(t);
  return i === -1 ? SYNCED_TABLES.length : i;
};
