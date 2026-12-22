import type { PgPool } from '../db/pool.js';
import { v4 as uuid } from 'uuid';

export type ConflictType =
  | 'unit_sold_twice' | 'duplicate_transaction_ref' | 'duplicate_customer_cnic'
  | 'overpayment' | 'credit_limit_exceeded' | 'negative_stock'
  | 'clock_skew' | 'master_data_edit';

export interface ConflictInput {
  conflictType: ConflictType;
  tableName: string;
  recordIds: string[];
  details?: Record<string, unknown>;
}

export class ConflictRepository {
  constructor(private readonly pool: PgPool) {}

  async insert(input: ConflictInput): Promise<string> {
    const id = uuid();
    await this.pool.query(
      `INSERT INTO sync_conflicts (id, conflict_type, table_name, record_ids, details, status, detected_at)
       VALUES ($1, $2, $3, $4, $5, 'open', $6)`,
      [
        id,
        input.conflictType,
        input.tableName,
        JSON.stringify(input.recordIds),
        input.details ? JSON.stringify(input.details) : null,
        new Date().toISOString(),
      ],
    );
    return id;
  }

  async findByTypeAndRecords(conflictType: ConflictType, recordIds: string[]): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM sync_conflicts WHERE conflict_type = $1 AND record_ids = $2 LIMIT 1`,
      [conflictType, JSON.stringify(recordIds)],
    );
    return rows.length > 0;
  }
}
