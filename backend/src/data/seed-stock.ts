/**
 * Seed opening stock: qty 10 for every active product in a branch.
 * Idempotent — skips any product that already has a stock movement in this branch.
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const DEFAULT_QTY = 10;

function seedStock(dbPath: string): void {
  console.log(`\nSeeding stock in: ${dbPath}`);
  const db = new Database(dbPath);

  const branch = db.prepare(`SELECT id, code FROM branches LIMIT 1`).get() as { id: string; code: string } | undefined;
  if (!branch) { console.log('  No branch found — skipped.'); db.close(); return; }

  const device = db.prepare(`SELECT id FROM devices WHERE branch_id = ? AND status = 'active' LIMIT 1`).get(branch.id) as { id: string } | undefined;
  if (!device) { console.log('  No active device found — skipped.'); db.close(); return; }

  const admin = db.prepare(`SELECT id FROM users WHERE username = 'admin' LIMIT 1`).get() as { id: string } | undefined;
  if (!admin) { console.log('  No admin user found — skipped.'); db.close(); return; }

  const products = db.prepare(
    `SELECT id, model_code, cost_price FROM products WHERE is_active = 1 AND deleted_at IS NULL`,
  ).all() as { id: string; model_code: string; cost_price: number }[];

  // Find products that already have stock movements in this branch
  const existing = new Set<string>(
    (db.prepare(
      `SELECT DISTINCT product_id FROM stock_movements WHERE branch_id = ?`,
    ).all(branch.id) as { product_id: string }[]).map(r => r.product_id),
  );

  const insert = db.prepare(
    `INSERT INTO stock_movements
       (id, branch_id, product_id, stock_unit_id, qty_change, movement_type,
        ref_type, ref_id, unit_cost, reason, approved_by, created_by, device_id, created_at)
     VALUES (?, ?, ?, NULL, ?, 'opening', NULL, NULL, ?, 'Initial stock seeding', NULL, ?, ?, ?)`,
  );

  const now = new Date().toISOString();
  let inserted = 0;
  let skipped = 0;

  // Use a simple incrementing suffix for IDs since we don't want to import the full id utils
  const seed = db.transaction(() => {
    for (const product of products) {
      if (existing.has(product.id)) { skipped++; continue; }
      // Generate a simple unique ID using timestamp + product id prefix
      const id = `seed-${Date.now()}-${product.id.slice(0, 8)}-${inserted}`;
      insert.run(id, branch.id, product.id, DEFAULT_QTY, product.cost_price, admin.id, device.id, now);
      inserted++;
    }
  });

  seed();
  console.log(`  Branch ${branch.code}: inserted ${inserted} movements, skipped ${skipped} (already had stock)`);
  db.close();
}

const devDb = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/dawlance.sqlite');
const electronDb = path.join(os.homedir(), 'AppData', 'Roaming', '@dawlance', 'desktop', 'data', 'dawlance.db');

import { existsSync } from 'node:fs';

if (existsSync(devDb)) seedStock(devDb);
else console.log(`Dev DB not found: ${devDb}`);

if (existsSync(electronDb)) seedStock(electronDb);
else console.log(`Electron DB not found: ${electronDb}`);
