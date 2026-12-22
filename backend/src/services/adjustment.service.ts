import type { AdjustmentRepository } from '../repositories/adjustment.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateAdjustmentInput {
  readonly customerId: string;
  readonly saleId?: string;
  readonly planId?: string;
  readonly adjustmentType: 'late_fee_waiver' | 'discount' | 'early_settlement_discount' | 'write_off' | 'manual_charge' | 'opening_balance';
  readonly amount: number;
  readonly reason: string;
}

export class AdjustmentService {
  constructor(
    private readonly adjRepo: AdjustmentRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateAdjustmentInput, actor: Actor): { id: string } {
    const adjId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.adjRepo.insert({
        id: adjId,
        customer_id: input.customerId,
        sale_id: input.saleId ?? null,
        plan_id: input.planId ?? null,
        adjustment_type: input.adjustmentType,
        amount: input.amount,
        reason: input.reason,
        approved_by: actor.userId,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'balance_adjustments',
        recordId: adjId,
        action: 'insert',
        newValues: { adjustment_type: input.adjustmentType, amount: input.amount, reason: input.reason },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: adjId };
  }

  findById(id: string) {
    const row = this.adjRepo.findById(id);
    if (!row) throw new NotFoundError('BalanceAdjustment', id);
    return row;
  }
}
