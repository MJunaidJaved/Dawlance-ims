import { BaseRepository } from './base.repository.js';
import type { SupplierRow } from '../models/supplier.model.js';

export class SupplierRepository extends BaseRepository<SupplierRow> {
  protected readonly table = 'suppliers';

  findAll(): SupplierRow[] {
    return this.stmt(
      'SELECT * FROM suppliers WHERE deleted_at IS NULL ORDER BY name',
    ).all() as SupplierRow[];
  }

  insert(row: SupplierRow): void {
    this.stmt(
      `INSERT INTO suppliers (id, name, phone, address, opening_balance, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(row.id, row.name, row.phone, row.address, row.opening_balance, row.created_at, row.updated_at);
  }

  update(row: SupplierRow): void {
    this.stmt(
      `UPDATE suppliers SET name = ?, phone = ?, address = ?, opening_balance = ?, updated_at = ?
       WHERE id = ?`,
    ).run(row.name, row.phone, row.address, row.opening_balance, row.updated_at, row.id);
  }

  softDelete(id: string, deletedAt: string): void {
    this.stmt(
      'UPDATE suppliers SET deleted_at = ?, updated_at = ? WHERE id = ?',
    ).run(deletedAt, deletedAt, id);
  }
}
