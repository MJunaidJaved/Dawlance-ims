import type { CategoryRepository } from '../repositories/category.repository.js';
import type { AsyncAuditWriter } from './asyncAudit.writer.js';
import type { AsyncUnitOfWork } from '../db/asyncTransaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateCategoryInput {
  readonly name: string;
  readonly parentId?: string | null | undefined;
}

interface UpdateCategoryInput {
  readonly name: string;
  readonly parentId?: string | null | undefined;
}

export class CategoryService {
  constructor(
    private readonly repo: CategoryRepository,
    private readonly audit: AsyncAuditWriter,
    private readonly uow: AsyncUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async create(input: CreateCategoryInput, actor: Actor): Promise<{ id: string }> {
    const now = this.clock.nowIso();
    const id = this.ids.next();
    const row = {
      id,
      name: input.name,
      parent_id: input.parentId ?? null,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };

    await this.uow.run(async (tx) => {
      await this.repo.insert(row, tx);
      await this.audit.write({
        tableName: 'categories',
        recordId: id,
        action: 'insert',
        newValues: row,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });
    return { id };
  }

  async update(id: string, input: UpdateCategoryInput, actor: Actor): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Category', id);

    const now = this.clock.nowIso();
    const updated = {
      ...existing,
      name: input.name,
      parent_id: input.parentId ?? existing.parent_id,
      updated_at: now,
    };

    await this.uow.run(async (tx) => {
      await this.repo.update(updated, tx);
      await this.audit.write({
        tableName: 'categories',
        recordId: id,
        action: 'update',
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });
  }

  async softDelete(id: string, actor: Actor): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Category', id);

    const now = this.clock.nowIso();
    await this.uow.run(async (tx) => {
      await this.repo.softDelete(id, now, tx);
      await this.audit.write({
        tableName: 'categories',
        recordId: id,
        action: 'soft_delete',
        oldValues: existing as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });
  }

  findAll() { return this.repo.findAll(); }

  async findById(id: string) {
    const row = await this.repo.findById(id);
    if (!row || row.deleted_at !== null) throw new NotFoundError('Category', id);
    return row;
  }
}
