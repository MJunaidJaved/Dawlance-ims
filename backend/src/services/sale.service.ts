import type { SaleRepository } from '../repositories/sale.repository.js';
import type { InstallmentRepository } from '../repositories/installment.repository.js';
import type { PaymentRepository } from '../repositories/payment.repository.js';
import type { InventoryRepository } from '../repositories/inventory.repository.js';
import type { PlanTemplateRepository } from '../repositories/planTemplate.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { CustomerRepository } from '../repositories/customer.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';
import {
  paisa, subMoney, addMoney, mulMoney, divMoney, type Paisa, ZERO_PAISA,
  buildSchedule,
  type PlanTermsSnapshot,
} from '@dawlance/shared';

interface SaleItemInput {
  readonly productId: string;
  readonly stockUnitId?: string | undefined;
  readonly quantity: number;
  readonly unitCashPrice: number;
  readonly unitSalePrice: number;
  readonly unitCost: number;
  readonly lineDiscount?: number | undefined;
}

interface CreateSaleInput {
  readonly id?: string | undefined;
  readonly customerId?: string | undefined;
  readonly saleType: 'cash' | 'credit' | 'installment' | 'bank_installment';
  readonly saleDate: string;
  readonly planTemplateId?: string | undefined;
  readonly advanceAmount?: number | undefined;
  readonly items: readonly SaleItemInput[];
  readonly guarantorIds?: readonly string[] | undefined;
  readonly notes?: string | undefined;
  readonly discountAmount?: number | undefined;
  readonly discountApprovedBy?: string | undefined;
  /** How a cash sale was paid. Omitted = exact cash. */
  readonly payment?: { readonly method: 'cash' | 'bank' | 'jazzcash' | 'easypaisa' | 'bank_card'; readonly tenderedAmount?: number | undefined; readonly transactionRef?: string | undefined } | undefined;
}

export class SaleService {
  constructor(
    private readonly saleRepo: SaleRepository,
    private readonly installmentRepo: InstallmentRepository,
    private readonly paymentRepo: PaymentRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly planTemplateRepo: PlanTemplateRepository,
    private readonly customerRepo: CustomerRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateSaleInput, actor: Actor): { id: string; saleNo: string; planId?: string; receiptNo?: string; tendered?: number; changeDue?: number } {
    if (input.items.length === 0) {
      throw new ValidationError('EMPTY_SALE', 'Sale must have at least one item');
    }
    if (input.saleType !== 'cash' && !input.customerId) {
      throw new ValidationError('CUSTOMER_REQUIRED', 'Customer is required for non-cash sales');
    }

    if (input.customerId && input.saleType !== 'cash') {
      const cust = this.customerRepo.findByIdFull(input.customerId);
      if (!cust) throw new NotFoundError('Customer', input.customerId);
      if (cust.status === 'blacklisted') {
        throw new ValidationError('CUSTOMER_BLACKLISTED', 'Cannot create non-cash sale for a blacklisted customer');
      }
      if (cust.credit_limit != null && cust.credit_limit > 0 && input.saleType === 'credit') {
        const currentBalance = cust.balance ?? 0;
        const saleTotal = input.items.reduce((sum, it) => sum + it.unitSalePrice * it.quantity, 0);
        if (currentBalance + saleTotal > cust.credit_limit) {
          throw new ValidationError('CREDIT_LIMIT_EXCEEDED', 'Sale would exceed the customer credit limit');
        }
      }
    }

    const saleId = input.id ?? this.ids.next();

    // Idempotency: if sale already exists, return it
    const existing = this.saleRepo.findById(saleId);
    if (existing) {
      const plans = this.installmentRepo.findBySale(saleId);
      return { id: saleId, saleNo: existing.sale_no, ...(plans[0]?.id !== undefined ? { planId: plans[0].id } : {}) };
    }

    // Stock check before entering the transaction (optimistic — re-verified inside with the atomic update)
    for (const item of input.items) {
      const available = this.inventoryRepo.stockOnHand(actor.branchId, item.productId);
      if (available < item.quantity) {
        throw new ValidationError(
          'INSUFFICIENT_STOCK',
          `Not enough stock for product ${item.productId}. Available: ${available}, requested: ${item.quantity}`,
        );
      }
    }

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);
    const now = this.clock.nowIso();

    return this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const saleNo = this.docSeq.next(actor.deviceId, 'sale', br.code, device.code);

      // Compute totals
      let subtotalCash: Paisa = ZERO_PAISA;
      let totalPayable: Paisa = ZERO_PAISA;
      const itemRows: Array<{
        id: string; sale_id: string; product_id: string; stock_unit_id: string | null;
        quantity: number; unit_cash_price: number; unit_sale_price: number;
        unit_cost: number; line_discount: number; line_total: number;
      }> = [];

      for (const item of input.items) {
        const lineTotal = mulMoney(paisa(item.unitSalePrice), item.quantity);
        const lineCash = mulMoney(paisa(item.unitCashPrice), item.quantity);
        const lineDiscount = paisa(item.lineDiscount ?? 0);
        subtotalCash = addMoney(subtotalCash, lineCash);
        totalPayable = addMoney(totalPayable, subMoney(lineTotal, lineDiscount));
        itemRows.push({
          id: this.ids.next(),
          sale_id: saleId,
          product_id: item.productId,
          stock_unit_id: item.stockUnitId ?? null,
          quantity: item.quantity,
          unit_cash_price: item.unitCashPrice,
          unit_sale_price: item.unitSalePrice,
          unit_cost: item.unitCost,
          line_discount: item.lineDiscount ?? 0,
          line_total: subMoney(lineTotal, lineDiscount),
        });
      }

      const discountAmount = paisa(input.discountAmount ?? 0);
      totalPayable = subMoney(totalPayable, discountAmount);
      const markupAmount = subMoney(totalPayable, subtotalCash);

      this.saleRepo.insert({
        id: saleId,
        sale_no: saleNo,
        branch_id: actor.branchId,
        customer_id: input.customerId ?? null,
        sale_type: input.saleType,
        sale_date: input.saleDate,
        salesperson_id: actor.userId,
        subtotal_cash_price: subtotalCash,
        discount_amount: discountAmount,
        discount_approved_by: input.discountApprovedBy ?? null,
        markup_amount: markupAmount,
        total_payable: totalPayable,
        bank_name: null,
        bank_fee_amount: 0,
        plan_template_id: input.planTemplateId ?? null,
        is_opening_balance: 0,
        import_batch_id: null,
        notes: input.notes ?? null,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      // Re-verify stock inside transaction to prevent TOCTOU race
      for (const ir of itemRows) {
        const currentStock = this.inventoryRepo.stockOnHand(actor.branchId, ir.product_id);
        if (currentStock < ir.quantity) {
          throw new ValidationError(
            'INSUFFICIENT_STOCK',
            `Stock depleted for product ${ir.product_id}. Available: ${currentStock}, requested: ${ir.quantity}`,
          );
        }
      }

      for (const ir of itemRows) {
        this.saleRepo.insertItem(ir);

        // Stock movement for the sale
        this.inventoryRepo.insertMovement({
          id: this.ids.next(),
          branch_id: actor.branchId,
          product_id: ir.product_id,
          stock_unit_id: ir.stock_unit_id,
          qty_change: -ir.quantity,
          movement_type: 'sale',
          ref_type: 'sale',
          ref_id: saleId,
          unit_cost: ir.unit_cost,
          reason: null,
          approved_by: null,
          created_by: actor.userId,
          device_id: actor.deviceId,
          created_at: now,
          server_received_at: null,
        });

        // Update stock unit status if serialized
        if (ir.stock_unit_id) {
          this.inventoryRepo.updateUnitStatus(ir.stock_unit_id, 'sold', null, now);
        }
      }

      // Guarantors
      const guarantorIds = input.guarantorIds ?? [];
      for (const gId of guarantorIds) {
        this.saleRepo.insertGuarantor({ sale_id: saleId, guarantor_id: gId, relation: null });
      }

      let planId: string | undefined;

      // Installment plan
      if (input.saleType === 'installment' && input.planTemplateId) {
        const tmpl = this.planTemplateRepo.findById(input.planTemplateId);
        if (!tmpl) throw new NotFoundError('PlanTemplate', input.planTemplateId);

        // Guarantor count check
        if (guarantorIds.length < tmpl.guarantors_required) {
          throw new ValidationError(
            'INSUFFICIENT_GUARANTORS',
            `Need ${tmpl.guarantors_required} guarantor(s), got ${guarantorIds.length}`,
          );
        }

        const advanceAmount = paisa(input.advanceAmount ?? 0);
        const financedAmount = subMoney(totalPayable, advanceAmount);

        const months = tmpl.installments_count ?? 12;
        const installmentAmount = divMoney(financedAmount, months);

        // Build terms snapshot
        const termsSnapshot: PlanTermsSnapshot = {
          pricingMethod: this.reverseMapPricing(tmpl.pricing_method),
          pricingParams: {
            fixedMarkupPaisa: tmpl.markup_value,
          },
          months,
          advance: {
            mode: tmpl.advance_type as 'none' | 'percent' | 'fixed',
            base: 'total_payable',
            percentBps: tmpl.advance_type === 'percent' ? tmpl.advance_value : undefined,
            fixedPaisa: tmpl.advance_type === 'fixed' ? tmpl.advance_value : undefined,
          },
          lateFeeMethod: this.mapLateFee(tmpl.late_fee_type),
          lateFeeParams: {},
          paymentAllocationOrder: 'late_fee_first',
          allowOverpayment: false,
          defaultRules: {
            missedInstallments: tmpl.default_after_missed ?? undefined,
          },
          guarantorCountRequired: tmpl.guarantors_required,
        };

        planId = this.ids.next();
        this.installmentRepo.insert({
          id: planId,
          sale_id: saleId,
          version: 1,
          parent_plan_id: null,
          status: 'active',
          start_date: input.saleDate,
          financed_amount: financedAmount,
          advance_amount: advanceAmount,
          installments_count: months,
          frequency: tmpl.frequency,
          installment_amount: installmentAmount,
          terms_snapshot: JSON.stringify(termsSnapshot),
          restructure_reason: null,
          approved_by: null,
          created_by: actor.userId,
          device_id: actor.deviceId,
          created_at: now,
          server_received_at: null,
        });

        // Build schedule using shared library
        const schedule = buildSchedule({
          financedPaisa: financedAmount,
          months,
          firstDueDate: this.nextMonth(input.saleDate),
        });

        for (const row of schedule) {
          this.installmentRepo.insertScheduleRow({
            id: this.ids.next(),
            plan_id: planId,
            seq_no: row.installmentNo,
            due_date: row.dueDate,
            amount_due: row.amountPaisa,
          });
        }

        // Record advance payment
        if (advanceAmount > 0) {
          const receiptNo = this.docSeq.next(actor.deviceId, 'receipt', br.code, device.code);
          this.paymentRepo.insert({
            id: this.ids.next(),
            receipt_no: receiptNo,
            branch_id: actor.branchId,
            customer_id: input.customerId ?? null,
            sale_id: saleId,
            plan_id: planId,
            purpose: 'advance',
            method: 'cash',
            amount: advanceAmount,
            payment_account_id: null,
            transaction_ref: null,
            payer_name: null,
            payer_number: null,
            needs_verification: 0,
            received_by: actor.userId,
            collected_by: null,
            received_at: now,
            notes: null,
            is_opening_balance: 0,
            import_batch_id: null,
            device_id: actor.deviceId,
            created_at: now,
            server_received_at: null,
            tendered_amount: null,
            change_amount: 0,
          });
        }
      }

      // A cash sale is paid on the spot: record the payment in the same transaction so the drawer, the
      // collections report and the day closing all see it. Cash over the total is change, handed back now.
      let cashReceipt: { receiptNo: string; tendered: number; changeDue: number } | undefined;
      if (input.saleType === 'cash' && totalPayable > 0) {
        const method = input.payment?.method ?? 'cash';
        const tendered = paisa(input.payment?.tenderedAmount ?? totalPayable);
        if (tendered < totalPayable) {
          throw new ValidationError('CASH_SHORT', `Amount received (${tendered}) is less than the total (${totalPayable})`);
        }
        if (method !== 'cash' && tendered !== totalPayable) {
          throw new ValidationError('EXACT_AMOUNT_REQUIRED', 'Online and card payments must be for the exact total; change can only be given for cash');
        }
        if (method !== 'cash' && !input.payment?.transactionRef) {
          throw new ValidationError('TRANSACTION_REF_REQUIRED', 'Enter the transaction reference for a non-cash payment');
        }
        const changeDue = subMoney(tendered, totalPayable);
        const receiptNo = this.docSeq.next(actor.deviceId, 'receipt', br.code, device.code);
        this.paymentRepo.insert({
          id: this.ids.next(),
          receipt_no: receiptNo,
          branch_id: actor.branchId,
          customer_id: input.customerId ?? null,
          sale_id: saleId,
          plan_id: null,
          purpose: 'cash_sale',
          method,
          amount: totalPayable,
          payment_account_id: null,
          transaction_ref: input.payment?.transactionRef ?? null,
          payer_name: null,
          payer_number: null,
          needs_verification: method === 'cash' ? 0 : 1,
          received_by: actor.userId,
          collected_by: null,
          received_at: now,
          notes: null,
          is_opening_balance: 0,
          import_batch_id: null,
          device_id: actor.deviceId,
          created_at: now,
          server_received_at: null,
          tendered_amount: tendered,
          change_amount: changeDue,
        });
        cashReceipt = { receiptNo, tendered, changeDue };
      }

      this.audit.write({
        tableName: 'sales',
        recordId: saleId,
        action: 'insert',
        newValues: { sale_no: saleNo, total_payable: totalPayable, items: itemRows.length },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: saleId, saleNo, ...(planId !== undefined ? { planId } : {}), ...(cashReceipt ?? {}) };
    });
  }

  findById(id: string) {
    const row = this.saleRepo.findById(id);
    if (!row) throw new NotFoundError('Sale', id);
    const items = this.saleRepo.findItemsBySale(id);
    return { ...row, items };
  }

  list(branchId: string, query: Record<string, string>) {
    return this.saleRepo.list(branchId, {
      saleType: query['sale_type'] ?? query['saleType'],
      period: query['period'],
      status: query['status'],
    });
  }

  private nextMonth(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number) as [number, number, number];
    let ny = y;
    let nm = m + 1;
    if (nm > 12) { nm = 1; ny += 1; }
    const maxDay = new Date(ny, nm, 0).getDate();
    const nd = Math.min(d, maxDay);
    return `${ny.toString().padStart(4, '0')}-${nm.toString().padStart(2, '0')}-${nd.toString().padStart(2, '0')}`;
  }

  private reverseMapPricing(dbMethod: string): 'fixed_installment_price' | 'percent_markup_total' | 'percent_per_month' | 'fixed_markup_amount' {
    const map: Record<string, 'fixed_installment_price' | 'percent_markup_total' | 'percent_per_month' | 'fixed_markup_amount'> = {
      fixed_price: 'fixed_installment_price',
      markup_total_pct: 'percent_markup_total',
      markup_monthly_pct: 'percent_per_month',
      markup_fixed_amount: 'fixed_markup_amount',
    };
    return map[dbMethod] ?? 'fixed_markup_amount';
  }

  private mapLateFee(dbType: string): 'none' | 'fixed_per_day' | 'fixed_per_installment' | 'percent_of_overdue_per_month' {
    const map: Record<string, 'none' | 'fixed_per_day' | 'fixed_per_installment' | 'percent_of_overdue_per_month'> = {
      none: 'none',
      fixed_per_day: 'fixed_per_day',
      fixed_once: 'fixed_per_installment',
      pct_per_month: 'percent_of_overdue_per_month',
    };
    return map[dbType] ?? 'none';
  }
}
