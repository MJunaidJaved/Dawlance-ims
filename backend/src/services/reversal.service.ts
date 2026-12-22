import type { ReversalRepository } from '../repositories/reversal.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { ConflictError } from '../utils/AppError.js';
import type { ReversalRow } from '../models/reversal.model.js';

interface CreateReversalInput {
  readonly refType: ReversalRow['ref_type'];
  readonly refId: string;
  readonly reason: string;
}

export class ReversalService {
  constructor(
    private readonly reversalRepo: ReversalRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateReversalInput, actor: Actor): { id: string } {
    const existing = this.reversalRepo.findByRef(input.refType, input.refId);
    if (existing) {
      throw new ConflictError(
        'ALREADY_REVERSED',
        `${input.refType} ${input.refId} already reversed`,
      );
    }

    const revId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.reversalRepo.insert({
        id: revId,
        ref_type: input.refType,
        ref_id: input.refId,
        reason: input.reason,
        approved_by: actor.userId,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'reversals',
        recordId: revId,
        action: 'insert',
        newValues: { ref_type: input.refType, ref_id: input.refId },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: revId };
  }
}
