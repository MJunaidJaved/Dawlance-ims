import type { SupplierRepository } from '../repositories/supplier.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateSupplierInput {
  readonly name: string;
  readonly phone?: string | null | undefined;
  readonly address?: string | null | undefined;
  readonly openingBalance?: number | undefined;
}

interface UpdateSupplierInput {
  readonly name?: string | undefined;
  readonly phone?: string | null | undefined;
  readonly address?: string | null | undefined;
}

export class SupplierService {
  constructor(
    private readonly repo: SupplierRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateSupplierInput, actor: Actor): { id: string } {
    const now = this.clock.nowIso();
    const id = this.ids.next();
    const row = {
      id,
      name: input.name,
      phone: input.phone ?? null,
      address: input.address ?? null,
      opening_balance: input.openingBalance ?? 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };

    this.uow.run(() => {
      this.repo.insert(row);
      this.audit.write({
        tableName: 'suppliers',
        recordId: id,
        action: 'insert',
        newValues: row as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
    return { id };
  }

  update(id: string, input: UpdateSupplierInput, actor: Actor): void {
    const existing = this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Supplier', id);

    const now = this.clock.nowIso();
    const updated = {
      ...existing,
      name: input.name ?? existing.name,
      phone: input.phone !== undefined ? input.phone : existing.phone,
      address: input.address !== undefined ? input.address : existing.address,
      updated_at: now,
    };

    this.uow.run(() => {
      this.repo.update(updated);
      this.audit.write({
        tableName: 'suppliers',
        recordId: id,
        action: 'update',
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
  }

  softDelete(id: string, actor: Actor): void {
    const existing = this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Supplier', id);

    const now = this.clock.nowIso();
    this.uow.run(() => {
      this.repo.softDelete(id, now);
      this.audit.write({
        tableName: 'suppliers',
        recordId: id,
        action: 'soft_delete',
        oldValues: existing as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
  }

  findAll() { return this.repo.findAll(); }

  findById(id: string) {
    const row = this.repo.findById(id);
    if (!row || row.deleted_at !== null) throw new NotFoundError('Supplier', id);
    return row;
  }
}
