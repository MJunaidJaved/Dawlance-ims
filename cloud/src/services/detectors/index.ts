import type { PgPool } from '../../db/pool.js';
import type { ConflictInput } from '../../repositories/conflict.repository.js';

export interface ConflictDetector {
  detect(tableName: string, recordId: string, deviceId: string): Promise<ConflictInput | null>;
}

// 1. Same serial unit sold by two devices
export class UnitSoldTwiceDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'sale_items') return null;

    const { rows } = await this.pool.query(
      `SELECT si.stock_unit_id, si.sale_id, si2.sale_id AS other_sale_id
       FROM sale_items si
       JOIN sale_items si2 ON si2.stock_unit_id = si.stock_unit_id AND si2.id != si.id
       WHERE si.id = $1 AND si.stock_unit_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=si.sale_id)
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=si2.sale_id)`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { stock_unit_id: string; sale_id: string; other_sale_id: string };
    return {
      conflictType: 'unit_sold_twice',
      tableName: 'sale_items',
      recordIds: [r.sale_id, r.other_sale_id].sort(),
      details: { stock_unit_id: r.stock_unit_id },
    };
  }
}

// 2. Same transaction ref used by two devices
export class DuplicateTransactionRefDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'payments') return null;

    const { rows } = await this.pool.query(
      `SELECT p.id, p.transaction_ref, p.method, p2.id AS other_id
       FROM payments p
       JOIN payments p2 ON p2.method = p.method AND p2.transaction_ref = p.transaction_ref AND p2.id != p.id
       WHERE p.id = $1 AND p.transaction_ref IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='payment' AND r.ref_id=p.id)
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='payment' AND r.ref_id=p2.id)`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { id: string; transaction_ref: string; method: string; other_id: string };
    return {
      conflictType: 'duplicate_transaction_ref',
      tableName: 'payments',
      recordIds: [r.id, r.other_id].sort(),
      details: { method: r.method, transaction_ref: r.transaction_ref },
    };
  }
}

// 3. Same CNIC on two customers from different devices
export class DuplicateCustomerCnicDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'customers') return null;

    const { rows } = await this.pool.query(
      `SELECT c.id, c.cnic, c2.id AS other_id
       FROM customers c
       JOIN customers c2 ON c2.cnic = c.cnic AND c2.id != c.id
       WHERE c.id = $1 AND c.cnic IS NOT NULL
       AND c.deleted_at IS NULL AND c2.deleted_at IS NULL`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { id: string; cnic: string; other_id: string };
    return {
      conflictType: 'duplicate_customer_cnic',
      tableName: 'customers',
      recordIds: [r.id, r.other_id].sort(),
      details: { cnic: r.cnic },
    };
  }
}

// 4. Total payments exceed total_payable for a sale
export class OverpaymentDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'payments') return null;

    const { rows } = await this.pool.query(
      `SELECT p.sale_id, s.total_payable,
              (SELECT COALESCE(SUM(ep.amount), 0) FROM v_effective_payments ep WHERE ep.sale_id = p.sale_id) AS total_paid
       FROM payments p
       JOIN sales s ON s.id = p.sale_id
       WHERE p.id = $1 AND p.sale_id IS NOT NULL`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { sale_id: string; total_payable: number; total_paid: number };
    if (Number(r.total_paid) <= Number(r.total_payable)) return null;

    return {
      conflictType: 'overpayment',
      tableName: 'payments',
      recordIds: [recordId],
      details: { sale_id: r.sale_id, total_payable: r.total_payable, total_paid: r.total_paid },
    };
  }
}

// 5. Customer balance exceeds credit limit
export class CreditLimitExceededDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'sales') return null;

    const { rows } = await this.pool.query(
      `SELECT s.customer_id, c.credit_limit, cb.balance
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN v_customer_balance cb ON cb.customer_id = c.id
       WHERE s.id = $1 AND c.credit_limit IS NOT NULL`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { customer_id: string; credit_limit: number; balance: number };
    if (Number(r.balance) <= Number(r.credit_limit)) return null;

    return {
      conflictType: 'credit_limit_exceeded',
      tableName: 'sales',
      recordIds: [recordId],
      details: { customer_id: r.customer_id, credit_limit: r.credit_limit, balance: r.balance },
    };
  }
}

// 6. Negative stock on hand
export class NegativeStockDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, _deviceId: string): Promise<ConflictInput | null> {
    if (tableName !== 'stock_movements') return null;

    const { rows } = await this.pool.query(
      `SELECT m.branch_id, m.product_id, v.qty_on_hand
       FROM stock_movements m
       JOIN v_stock_on_hand v ON v.branch_id = m.branch_id AND v.product_id = m.product_id
       WHERE m.id = $1 AND v.qty_on_hand < 0`,
      [recordId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { branch_id: string; product_id: string; qty_on_hand: number };
    return {
      conflictType: 'negative_stock',
      tableName: 'stock_movements',
      recordIds: [recordId],
      details: { branch_id: r.branch_id, product_id: r.product_id, qty_on_hand: r.qty_on_hand },
    };
  }
}

// 7. Device clock skew (created_at vs server_received_at)
export class ClockSkewDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, deviceId: string): Promise<ConflictInput | null> {
    // Only check tables that have both created_at and server_received_at
    const timeTables = ['sales', 'payments', 'purchases', 'stock_movements'];
    if (!timeTables.includes(tableName)) return null;

    const { rows } = await this.pool.query(
      `SELECT t.created_at, t.server_received_at, d.max_offline_hours
       FROM "${tableName}" t
       JOIN devices d ON d.id = $2
       WHERE t.id = $1 AND t.server_received_at IS NOT NULL`,
      [recordId, deviceId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { created_at: string; server_received_at: string; max_offline_hours: number };

    const created = new Date(r.created_at).getTime();
    const received = new Date(r.server_received_at).getTime();
    const diffHours = Math.abs(received - created) / (1000 * 60 * 60);

    if (diffHours <= r.max_offline_hours) return null;

    return {
      conflictType: 'clock_skew',
      tableName,
      recordIds: [recordId],
      details: { device_id: deviceId, created_at: r.created_at, server_received_at: r.server_received_at, diff_hours: Math.round(diffHours) },
    };
  }
}

// 8. Two devices edited the same master row
export class MasterDataEditDetector implements ConflictDetector {
  constructor(private readonly pool: PgPool) {}

  async detect(tableName: string, recordId: string, deviceId: string): Promise<ConflictInput | null> {
    const masterTables = ['customers', 'products', 'suppliers', 'categories', 'branches', 'plan_templates'];
    if (!masterTables.includes(tableName)) return null;

    const { rows } = await this.pool.query(
      `SELECT sl.device_id
       FROM sync_log sl
       WHERE sl.table_name = $1 AND sl.record_id = $2 AND sl.device_id != $3
       AND sl.operation = 'update'
       ORDER BY sl.server_seq DESC LIMIT 1`,
      [tableName, recordId, deviceId],
    );

    if (rows.length === 0) return null;
    const r = rows[0] as { device_id: string };

    return {
      conflictType: 'master_data_edit',
      tableName,
      recordIds: [recordId],
      details: { device_a: deviceId, device_b: r.device_id },
    };
  }
}
