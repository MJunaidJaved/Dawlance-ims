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
import { paisa, subMoney } from '@dawlance/shared';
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

  /** What is still owed against the thing this payment is for: the sale, else the plan, else the customer's balance. */
  private outstandingFor(input: CreatePaymentInput): number | undefined {
    if (input.saleId) {
      const sale = this.saleRepo.findById(input.saleId);
      if (!sale) throw new NotFoundError('Sale', input.saleId);
      return subMoney(paisa(sale.total_payable), paisa(this.paymentRepo.effectivePaidForSale(input.saleId)));
    }
    if (input.planId && input.purpose !== 'late_fee') return this.paymentRepo.planOutstanding(input.planId);
    if (input.customerId && input.purpose === 'credit') return this.paymentRepo.customerBalance(input.customerId);
    return undefined;
  }

  /**
   * `input.amount` is the money the customer handed over. If that is more than what is owed and it was
   * cash, only what is owed is recorded and the rest is change to give back on the spot. Online and card
   * payments cannot return change, so an overpayment there is refused.
   */
  create(input: CreatePaymentInput, actor: Actor): { id: string; receiptNo: string; applied: number; tendered: number; changeDue: number } {
    const paymentId = input.id ?? this.ids.next();

    // Idempotency: if payment already exists, return it
    const existing = this.paymentRepo.findById(paymentId);
    if (existing) {
      return {
        id: existing.id, receiptNo: existing.receipt_no, applied: existing.amount,
        tendered: existing.tendered_amount ?? existing.amount, changeDue: existing.change_amount,
      };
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

    const due = this.outstandingFor(input);
    let applied = paisa(input.amount);
    if (due !== undefined && input.amount > due) {
      if (input.method !== 'cash') {
        throw new ValidationError('OVERPAYMENT', `Payment ${input.amount} exceeds the amount due ${due}. Online and card payments must be for the exact amount.`);
      }
      if (due <= 0) throw new ValidationError('NOTHING_DUE', 'Nothing is owed on this account, so there is nothing to collect');
      applied = paisa(due);
    }
    const changeDue = subMoney(paisa(input.amount), applied);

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
        amount: applied,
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
        tendered_amount: input.method === 'cash' ? input.amount : null,
        change_amount: changeDue,
      });

      this.audit.write({
        tableName: 'payments',
        recordId: paymentId,
        action: 'insert',
        newValues: { receipt_no: receiptNo, amount: applied, tendered: input.amount, change: changeDue, method: input.method },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: paymentId, receiptNo, applied, tendered: input.amount, changeDue };
    });

    return result;
  }

  findById(id: string) {
    const row = this.paymentRepo.findById(id);
    if (!row) throw new NotFoundError('Payment', id);
    return row;
  }
}
