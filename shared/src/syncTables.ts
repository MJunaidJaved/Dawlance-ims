export const SYNCED_TABLES = [
  'branches',
  'users',
  'roles',
  'role_permissions',
  'devices',
  'categories',
  'products',
  'suppliers',
  'stock_units',
  'customers',
  'guarantors',
  'customer_guarantors',
  'plan_templates',
  'settings',
  'purchases',
  'purchase_items',
  'stock_movements',
  'transfers',
  'transfer_items',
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
  'closings',
  'audit_log',
] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

export const LOCAL_ONLY_TABLES = [
  'sync_outbox',
  'sync_state',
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

export const SYNC_KEY_MAP: Readonly<Record<string, readonly string[]>> = Object.freeze({
  role_permissions: ['role_id', 'permission'],
  customer_guarantors: ['customer_id', 'guarantor_id'],
});

export function isAppendOnly(table: string): table is AppendOnlyTable {
  return (APPEND_ONLY_TABLES as readonly string[]).includes(table);
}

export function isSynced(table: string): table is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(table);
}

export function isLocalOnly(table: string): table is LocalOnlyTable {
  return (LOCAL_ONLY_TABLES as readonly string[]).includes(table);
}
