/**
 * First-run setup: creates Branch B1, Device PC1, Owner role, and admin user.
 * Idempotent — skips if branches already exist.
 */

import { v7 as uuidv7 } from 'uuid';
import { Pbkdf2Hasher } from '../utils/password.js';
import type { Db } from '../db/connection.js';

export interface FirstRunResult {
  branchId: string;
  deviceId: string;
  roleId: string;
  userId: string;
  skipped: boolean;
}

export function seedFirstRun(db: Db): FirstRunResult {
  const existing = db.prepare("SELECT id FROM branches LIMIT 1").get() as { id: string } | undefined;
  if (existing) {
    return { branchId: '', deviceId: '', roleId: '', userId: '', skipped: true };
  }

  const now = new Date().toISOString();
  const hasher = new Pbkdf2Hasher();

  const branchId = uuidv7();
  const deviceId = uuidv7();
  const roleId = uuidv7();
  const userId = uuidv7();

  const run = db.transaction(() => {
    // Branch
    db.prepare(
      `INSERT INTO branches (id, code, name, phone, address, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(branchId, 'B1', 'Main Branch', null, null, now, now);

    // Device
    db.prepare(
      `INSERT INTO devices (id, branch_id, code, name, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(deviceId, branchId, 'PC1', 'POS Terminal 1', 'active', now, now);

    // Owner role with all permissions
    const allPerms = JSON.stringify([
      'user.manage', 'role.manage', 'branch.manage', 'device.manage', 'device.revoke',
      'setting.read', 'setting.write', 'category.manage', 'product.manage',
      'supplier.manage', 'purchase.create', 'purchase.read', 'inventory.read',
      'inventory.adjust', 'transfer.create', 'transfer.receive', 'customer.create',
      'customer.read', 'customer.update', 'guarantor.manage', 'plan_template.manage',
      'sale.create', 'sale.read', 'sale_return.create', 'installment.read',
      'installment.restructure', 'payment.create', 'payment.read', 'payment.verify',
      'adjustment.create', 'reversal.create', 'repossession.create',
      'closing.create', 'closing.reopen', 'import.run', 'report.read',
    ]);
    db.prepare(
      `INSERT INTO roles (id, name, permissions, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(roleId, 'Owner', allPerms, 1, now, now);

    // Admin user (all_branches = 1 so they see every branch)
    db.prepare(
      `INSERT INTO users (id, full_name, username, password_hash, phone, role_id,
       all_branches, is_active, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      userId, 'Admin', 'admin',
      hasher.hash('admin123'),
      null, roleId, 1, 1, now, now, null,
    );
  });

  run();
  return { branchId, deviceId, roleId, userId, skipped: false };
}
