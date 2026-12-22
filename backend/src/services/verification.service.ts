import type { VerificationRepository } from '../repositories/verification.repository.js';
import type { PaymentRepository } from '../repositories/payment.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';

interface VerifyPaymentInput {
  readonly decision: 'verified' | 'rejected';
  readonly reason?: string | undefined;
}

export class VerificationService {
  constructor(
    private readonly verificationRepo: VerificationRepository,
    private readonly paymentRepo: PaymentRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  verify(paymentId: string, input: VerifyPaymentInput, actor: Actor): { id: string } {
    const payment = this.paymentRepo.findById(paymentId);
    if (!payment) throw new NotFoundError('Payment', paymentId);
    if (!payment.needs_verification) {
      throw new ValidationError('NOT_VERIFIABLE', 'Cash payments do not need verification');
    }

    const verId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.verificationRepo.insert({
        id: verId,
        payment_id: paymentId,
        decision: input.decision,
        reason: input.reason ?? null,
        decided_by: actor.userId,
        device_id: actor.deviceId,
        decided_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'payment_verifications',
        recordId: verId,
        action: 'insert',
        newValues: { payment_id: paymentId, decision: input.decision },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: verId };
  }
}
