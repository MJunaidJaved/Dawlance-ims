export const ALL_PERMISSIONS = [
  'user.manage',
  'role.manage',
  'branch.manage',
  'device.manage',
  'device.revoke',
  'setting.read',
  'setting.write',
  'category.manage',
  'product.manage',
  'supplier.manage',
  'purchase.create',
  'purchase.read',
  'inventory.read',
  'inventory.adjust',
  'transfer.create',
  'transfer.receive',
  'customer.create',
  'customer.read',
  'customer.update',
  'guarantor.manage',
  'plan_template.manage',
  'sale.create',
  'sale.read',
  'sale_return.create',
  'installment.read',
  'installment.restructure',
  'payment.create',
  'payment.read',
  'payment.verify',
  'adjustment.create',
  'reversal.create',
  'repossession.create',
  'closing.create',
  'closing.reopen',
  'import.run',
  'report.read',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export const OWNER_ONLY_PERMISSIONS = [
  'setting.write',
  'role.manage',
  'device.revoke',
  'installment.restructure',
  'adjustment.create',
  'reversal.create',
  'repossession.create',
  'closing.reopen',
] as const satisfies readonly Permission[];

export type OwnerOnlyPermission = (typeof OWNER_ONLY_PERMISSIONS)[number];

const ALL_SET: ReadonlySet<string> = new Set(ALL_PERMISSIONS);
const OWNER_SET: ReadonlySet<string> = new Set(OWNER_ONLY_PERMISSIONS);

export function isKnownPermission(p: string): p is Permission {
  return ALL_SET.has(p);
}

export function isOwnerOnly(p: string): p is OwnerOnlyPermission {
  return OWNER_SET.has(p);
}
