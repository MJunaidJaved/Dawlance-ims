import type { ExpenseRepository } from '../repositories/expense.repository.js';
import type { AsyncAuditWriter } from './asyncAudit.writer.js';
import type { AsyncUnitOfWork } from '../db/asyncTransaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { ConflictError, NotFoundError } from '../utils/AppError.js';

export interface CreateExpenseInput {
  readonly expenseDate: string;
  readonly category: string;
  readonly description?: string | null | undefined;
  readonly amount: number; // paisa
  readonly paidFromCash: boolean;
}

export class ExpenseService {
  constructor(
    private readonly repo: ExpenseRepository,
    private readonly audit: AsyncAuditWriter,
    private readonly uow: AsyncUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async create(input: CreateExpenseInput, actor: Actor): Promise<{ id: string }> {
    const id = this.ids.next();
    const row = {
      id,
      branch_id: actor.branchId,
      expense_date: input.expenseDate,
      category: input.category,
      description: input.description ?? null,
      amount: input.amount,
      paid_from_cash: input.paidFromCash ? 1 : 0,
      created_by: actor.userId,
      device_id: actor.deviceId,
      created_at: this.clock.nowIso(),
      server_received_at: null,
      voided_at: null,
      voided_by: null,
      void_reason: null,
    };
    await this.uow.run(async tx => {
      await this.repo.insert(row, tx);
      await this.audit.write({
        tableName: 'expenses', recordId: id, action: 'insert',
        newValues: row, userId: actor.userId, deviceId: actor.deviceId,
      }, tx);
    });
    return { id };
  }

  async void(id: string, reason: string, actor: Actor): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.branch_id !== actor.branchId) throw new NotFoundError('Expense', id);
    if (existing.voided_at) throw new ConflictError('ALREADY_VOIDED', 'This expense has already been voided');
    const at = this.clock.nowIso();
    await this.uow.run(async tx => {
      if (!(await this.repo.markVoided(id, at, actor.userId, reason, tx))) {
        throw new ConflictError('ALREADY_VOIDED', 'This expense has already been voided');
      }
      await this.audit.write({
        tableName: 'expenses', recordId: id, action: 'update',
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: { voided_at: at, voided_by: actor.userId, void_reason: reason },
        userId: actor.userId, deviceId: actor.deviceId,
      }, tx);
    });
  }

  async report(branchId: string, from: string, to: string) {
    const [rows, byCategory, total] = await Promise.all([
      this.repo.list(branchId, from, to, 1000),
      this.repo.byCategory(branchId, from, to),
      this.repo.total(branchId, from, to),
    ]);
    return { rows, by_category: byCategory, total };
  }

  total(branchId: string, from: string, to: string) {
    return this.repo.total(branchId, from, to);
  }
}
