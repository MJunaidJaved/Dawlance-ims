import { BaseRepository } from './base.repository.js';
import type { PaymentVerificationRow } from '../models/verification.model.js';
import type { Db } from '../db/connection.js';

export class VerificationRepository extends BaseRepository<PaymentVerificationRow> {
  protected readonly table = 'payment_verifications';

  constructor(db: Db) {
    super(db);
  }

  insert(row: PaymentVerificationRow): void {
    this.stmt(
      `INSERT INTO payment_verifications (id, payment_id, decision, reason, decided_by, device_id, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.payment_id, row.decision, row.reason, row.decided_by,
      row.device_id, row.decided_at,
    );
  }

  findByPayment(paymentId: string): PaymentVerificationRow[] {
    return this.stmt(
      'SELECT * FROM payment_verifications WHERE payment_id = ? ORDER BY decided_at',
    ).all(paymentId) as PaymentVerificationRow[];
  }
}
