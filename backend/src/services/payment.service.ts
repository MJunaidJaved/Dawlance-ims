import type { PaymentRepository } from '../repositories/payment.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import type { SaleRepository } from '../repositories/sale.repository.js';
import { NotFoundError, ConflictError, ValidationError } from '../utils/AppError.js';

interface CreatePaymentInput {
  readonly id?: string | undefined;
  readonly customerId?: string | undefined;
  readonly saleId?: string | undefined;
  readonly planId?: string | undefined;
  readonly purpose: 'cash_sale' | 'advance' | 'installment' | 'credit' | 'late_fee' | 'early_settlement' | 'bank_installment_settlement';
  readonly method: 'cash' | 'bank' | 'jazzcash' | 'easypaisa' | 'bank_card';
  readonly amount: number;
  readonly paymentAccountId?: string | undefined;
  readonly transactionRef?: string | undefined;
  readonly payerName?: string | undefined;
  readonly payerNumber?: string | undefined;
  readonly notes?: string | undefined;
}

export class PaymentService {
  constructor(
    private readonly paymentRepo: PaymentRepository,
    private readonly saleRepo: SaleRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreatePaymentInput, actor: Actor): { id: string; receiptNo: string } {
    const paymentId = input.id ?? this.ids.next();

    // Idempotency: if payment already exists, return it
    const existing = this.paymentRepo.findById(paymentId);
    if (existing) {
      return { id: existing.id, receiptNo: existing.receipt_no };
    }

    // Duplicate transaction ref check
    if (input.transactionRef) {
      const dup = this.paymentRepo.findByTransactionRef(input.method, input.transactionRef);
      if (dup) {
        throw new ConflictError(
          'DUPLICATE_TRANSACTION_REF',
          `Transaction reference ${input.transactionRef} already used for method ${input.method}`,
        );
      }
    }

    if (input.saleId) {
      const sale = this.saleRepo.findById(input.saleId);
      if (!sale) throw new NotFoundError('Sale', input.saleId);
      const paid = this.paymentRepo.effectivePaidForSale(input.saleId);
      const remaining = sale.total_payable - paid;
      if (input.amount > remaining) {
        throw new ValidationError('OVERPAYMENT', `Payment ${input.amount} exceeds remaining balance ${remaining}`);
      }
    }

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const needsVerification = input.method !== 'cash' ? 1 : 0;
    const now = this.clock.nowIso();

    const result = this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const receiptNo = this.docSeq.next(actor.deviceId, 'receipt', br.code, device.code);

      this.paymentRepo.insert({
        id: paymentId,
        receipt_no: receiptNo,
        branch_id: actor.branchId,
        customer_id: input.customerId ?? null,
        sale_id: input.saleId ?? null,
        plan_id: input.planId ?? null,
        purpose: input.purpose,
        method: input.method,
        amount: input.amount,
        payment_account_id: input.paymentAccountId ?? null,
        transaction_ref: input.transactionRef ?? null,
        payer_name: input.payerName ?? null,
        payer_number: input.payerNumber ?? null,
        needs_verification: needsVerification,
        received_by: actor.userId,
        collected_by: null,
        received_at: now,
        notes: input.notes ?? null,
        is_opening_balance: 0,
        import_batch_id: null,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'payments',
        recordId: paymentId,
        action: 'insert',
        newValues: { receipt_no: receiptNo, amount: input.amount, method: input.method },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: paymentId, receiptNo };
    });

    return result;
  }

  findById(id: string) {
    const row = this.paymentRepo.findById(id);
    if (!row) throw new NotFoundError('Payment', id);
    return row;
  }
}
