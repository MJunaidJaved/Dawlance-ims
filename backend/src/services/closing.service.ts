import type { ClosingRepository } from '../repositories/closing.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { addMoney, subMoney, paisa } from '@dawlance/shared';
import { NotFoundError, ConflictError, ValidationError } from '../utils/AppError.js';

interface CreateClosingInput {
  readonly businessDate: string;
  readonly openingCash: number;
  readonly systemCashIn: number;
  readonly systemCashOut: number;
  readonly countedCash: number;
  readonly explanation?: string;
}

interface ReopenInput {
  readonly reason: string;
}

export class ClosingService {
  constructor(
    private readonly closingRepo: ClosingRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateClosingInput, actor: Actor): { id: string; closingNo: string } {
    const existing = this.closingRepo.findByDeviceAndDate(actor.deviceId, input.businessDate);
    if (existing) {
      throw new ConflictError('ALREADY_CLOSED', `Device ${actor.deviceId} already closed for ${input.businessDate}`);
    }

    const closingId = this.ids.next();
    const now = this.clock.nowIso();

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const expected = subMoney(addMoney(paisa(input.openingCash), paisa(input.systemCashIn)), paisa(input.systemCashOut));
    const difference = subMoney(paisa(input.countedCash), expected);
    if (difference !== 0 && !input.explanation?.trim()) {
      throw new ValidationError('EXPLANATION_REQUIRED', 'The counted cash does not match the system. Explain the difference before closing.');
    }

    const result = this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const closingNo = this.docSeq.next(actor.deviceId, 'closing', br.code, device.code);

      this.closingRepo.insert({
        id: closingId,
        closing_no: closingNo,
        branch_id: actor.branchId,
        device_id: actor.deviceId,
        business_date: input.businessDate,
        opening_cash: input.openingCash,
        system_cash_in: input.systemCashIn,
        system_cash_out: input.systemCashOut,
        counted_cash: input.countedCash,
        difference,
        explanation: input.explanation ?? null,
        closed_by: actor.userId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'day_closings',
        recordId: closingId,
        action: 'insert',
        newValues: { closing_no: closingNo, business_date: input.businessDate, difference },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: closingId, closingNo };
    });

    return result;
  }

  reopen(id: string, input: ReopenInput, actor: Actor): void {
    const closing = this.closingRepo.findById(id);
    if (!closing) throw new NotFoundError('DayClosing', id);

    this.uow.run(() => {
      this.closingRepo.deleteById(id);

      this.audit.write({
        tableName: 'day_closings',
        recordId: id,
        action: 'update',
        oldValues: { business_date: closing.business_date, closing_no: closing.closing_no },
        newValues: { action: 'reopen', reason: input.reason },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
  }

  findById(id: string) {
    const row = this.closingRepo.findById(id);
    if (!row) throw new NotFoundError('DayClosing', id);
    return row;
  }
}
