import { BaseRepository } from './base.repository.js';
import type { GuarantorRow } from '../models/guarantor.model.js';
import type { Db } from '../db/connection.js';

export class GuarantorRepository extends BaseRepository<GuarantorRow> {
  protected readonly table = 'guarantors';

  constructor(db: Db) {
    super(db);
  }

  insert(row: GuarantorRow): void {
    this.stmt(
      `INSERT INTO guarantors (id, customer_id, full_name, cnic, phone, address, occupation,
       created_by, device_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.customer_id, row.full_name, row.cnic, row.phone,
      row.address, row.occupation, row.created_by, row.device_id,
      row.created_at, row.updated_at,
    );
  }
}
