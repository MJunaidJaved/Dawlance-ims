/**
 * Every table that travels between the branch PC and the cloud, in dependency order: a table appears
 * after the tables its foreign keys point at, so applying a batch in this order never meets a missing parent.
 * Names are the real table names (they must match the SQLite and Postgres schemas exactly).
 */
export const SYNCED_TABLES = [
  'branches',
  'roles',
  'users',
  'devices',
  'categories',
  'products',
  'suppliers',
  'customers',
  'guarantors',
  'plan_templates',
  'settings',
  'payment_accounts',
  'plan_template_scopes',
  'product_plan_prices',
  'purchases',
  'purchase_items',
  'stock_units',
  'stock_movements',
  'stock_transfers',
  'stock_transfer_items',
  'sales',
  'sale_items',
  'installment_plans',
  'installment_schedule',
  'balance_adjustments',
  'payments',
  'payment_verifications',
  'sale_returns',
  'sale_return_items',
  'repossessions',
  'reversals',
  'attachments',
  'supplier_payments',
  'day_closings',
  'expenses',
  'audit_log',
] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

export const LOCAL_ONLY_TABLES = [
  'sync_outbox',
  'sync_state',
  'sync_control',
  'sync_parked',
  'sync_credentials',
  'document_sequences',
  'schema_migrations',
] as const;

export type LocalOnlyTable = (typeof LOCAL_ONLY_TABLES)[number];

export const APPEND_ONLY_TABLES = [
  'sales',
  'sale_items',
  'payments',
  'payment_verifications',
  'stock_movements',
  'balance_adjustments',
  'sale_returns',
  'sale_return_items',
  'repossessions',
  'reversals',
  'audit_log',
] as const;

export type AppendOnlyTable = (typeof APPEND_ONLY_TABLES)[number];


/** Position in the dependency order; unknown tables sort last. */
export function syncTableRank(table: string): number {
  const i = (SYNCED_TABLES as readonly string[]).indexOf(table);
  return i === -1 ? SYNCED_TABLES.length : i;
}

export function isAppendOnly(table: string): table is AppendOnlyTable {
  return (APPEND_ONLY_TABLES as readonly string[]).includes(table);
}

export function isSynced(table: string): table is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(table);
}

export function isLocalOnly(table: string): table is LocalOnlyTable {
  return (LOCAL_ONLY_TABLES as readonly string[]).includes(table);
}
