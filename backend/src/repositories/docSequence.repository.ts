import type { Db } from '../db/connection.js';
import type { Statement } from 'better-sqlite3';

export type DocType = 'sale' | 'receipt' | 'purchase' | 'transfer' | 'return' | 'supplier_payment' | 'closing';

const TYPE_LETTER: Record<DocType, string> = {
  sale: 'S',
  receipt: 'R',
  purchase: 'P',
  transfer: 'T',
  return: 'RT',
  supplier_payment: 'SP',
  closing: 'CL',
};

export class DocSequenceRepository {
  private upsertStmt: Statement | undefined;

  constructor(private readonly db: Db) {}

  next(deviceId: string, docType: DocType, branchCode: string, deviceCode: string): string {
    if (!this.upsertStmt) {
      this.upsertStmt = this.db.prepare(
        `INSERT INTO document_sequences (device_id, doc_type, next_number)
         VALUES (?, ?, 1)
         ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = next_number + 1
         RETURNING next_number`,
      );
    }

    const row = this.upsertStmt.get(deviceId, docType) as { next_number: number };
    const num = row.next_number;
    const letter = TYPE_LETTER[docType];
    const padded = num.toString().padStart(6, '0');
    return `${branchCode}-${deviceCode}-${letter}${padded}`;
  }
}
