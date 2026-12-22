import { z } from 'zod';
import { type Paisa, type Bps, paisa, bps } from './money.js';
import {
  type PricingMethod,
  type PricingParams,
  type AdvanceMode,
  type AdvanceBase,
} from './pricing.js';
import { type LateFeeMethod, type LateFeeParams } from './lateFee.js';

export type PaymentAllocationOrder = 'late_fee_first' | 'principal_first';

const nonNegPaisaSchema = z.number().int().nonnegative();
const bpsSchema = z.number().int().nonnegative();
const monthsSchema = z.number().int().min(1);

const pricingParamsSchema = z.object({
  fixedTotalPaisa: nonNegPaisaSchema.optional(),
  markupBps: bpsSchema.optional(),
  perMonthBps: bpsSchema.optional(),
  fixedMarkupPaisa: nonNegPaisaSchema.optional(),
});

const advanceSchema = z.object({
  mode: z.enum(['none', 'percent', 'fixed']),
  base: z.enum(['cash_price', 'total_payable']),
  percentBps: bpsSchema.optional(),
  fixedPaisa: nonNegPaisaSchema.optional(),
  minimumPaisa: nonNegPaisaSchema.optional(),
});

const lateFeeParamsSchema = z.object({
  perDayPaisa: nonNegPaisaSchema.optional(),
  perInstallmentPaisa: nonNegPaisaSchema.optional(),
  perMonthBps: bpsSchema.optional(),
  graceDays: z.number().int().nonnegative().optional(),
  capPaisa: nonNegPaisaSchema.optional(),
  capBps: bpsSchema.optional(),
});

const defaultRulesSchema = z.object({
  missedInstallments: z.number().int().positive().optional(),
  daysOverdue: z.number().int().positive().optional(),
});

export const planTermsSchema = z.object({
  pricingMethod: z.enum([
    'fixed_installment_price',
    'percent_markup_total',
    'percent_per_month',
    'fixed_markup_amount',
  ]),
  pricingParams: pricingParamsSchema,
  months: monthsSchema,
  advance: advanceSchema,
  lateFeeMethod: z.enum([
    'none',
    'fixed_per_day',
    'fixed_per_installment',
    'percent_of_overdue_per_month',
  ]),
  lateFeeParams: lateFeeParamsSchema,
  paymentAllocationOrder: z
    .enum(['late_fee_first', 'principal_first'])
    .default('late_fee_first'),
  allowOverpayment: z.boolean().default(false),
  defaultRules: defaultRulesSchema,
  guarantorCountRequired: z.number().int().nonnegative().default(0),
  dueDayOfMonth: z.number().int().min(1).max(31).optional(),
});

export type PlanTermsSnapshot = z.infer<typeof planTermsSchema>;

function brandLateFeeParams(raw: PlanTermsSnapshot['lateFeeParams']): LateFeeParams {
  const out: {
    perDayPaisa?: Paisa;
    perInstallmentPaisa?: Paisa;
    perMonthBps?: Bps;
    graceDays?: number;
    capPaisa?: Paisa;
    capBps?: Bps;
  } = {};
  if (raw.perDayPaisa !== undefined) out.perDayPaisa = paisa(raw.perDayPaisa);
  if (raw.perInstallmentPaisa !== undefined) out.perInstallmentPaisa = paisa(raw.perInstallmentPaisa);
  if (raw.perMonthBps !== undefined) out.perMonthBps = bps(raw.perMonthBps);
  if (raw.graceDays !== undefined) out.graceDays = raw.graceDays;
  if (raw.capPaisa !== undefined) out.capPaisa = paisa(raw.capPaisa);
  if (raw.capBps !== undefined) out.capBps = bps(raw.capBps);
  return out;
}

function brandPricingParams(raw: PlanTermsSnapshot['pricingParams']): PricingParams {
  const out: {
    fixedTotalPaisa?: Paisa;
    markupBps?: Bps;
    perMonthBps?: Bps;
    fixedMarkupPaisa?: Paisa;
  } = {};
  if (raw.fixedTotalPaisa !== undefined) out.fixedTotalPaisa = paisa(raw.fixedTotalPaisa);
  if (raw.markupBps !== undefined) out.markupBps = bps(raw.markupBps);
  if (raw.perMonthBps !== undefined) out.perMonthBps = bps(raw.perMonthBps);
  if (raw.fixedMarkupPaisa !== undefined) out.fixedMarkupPaisa = paisa(raw.fixedMarkupPaisa);
  return out;
}

export class PlanTerms {
  private constructor(private readonly snapshot: PlanTermsSnapshot) {}

  static parse(raw: unknown): PlanTerms {
    const snapshot = planTermsSchema.parse(raw);
    return new PlanTerms(snapshot);
  }

  static fromSnapshot(json: string): PlanTerms {
    const raw: unknown = JSON.parse(json);
    return PlanTerms.parse(raw);
  }

  toSnapshot(): string {
    return JSON.stringify(this.snapshot);
  }

  pricingMethod(): PricingMethod {
    return this.snapshot.pricingMethod;
  }

  pricingParams(): PricingParams {
    return brandPricingParams(this.snapshot.pricingParams);
  }

  months(): number {
    return this.snapshot.months;
  }

  advanceMode(): AdvanceMode {
    return this.snapshot.advance.mode;
  }

  advanceBase(): AdvanceBase {
    return this.snapshot.advance.base;
  }

  advancePercentBps(): Bps | undefined {
    return this.snapshot.advance.percentBps !== undefined
      ? bps(this.snapshot.advance.percentBps)
      : undefined;
  }

  advanceFixedPaisa(): Paisa | undefined {
    return this.snapshot.advance.fixedPaisa !== undefined
      ? paisa(this.snapshot.advance.fixedPaisa)
      : undefined;
  }

  advanceMinimumPaisa(): Paisa | undefined {
    return this.snapshot.advance.minimumPaisa !== undefined
      ? paisa(this.snapshot.advance.minimumPaisa)
      : undefined;
  }

  lateFeeMethod(): LateFeeMethod {
    return this.snapshot.lateFeeMethod;
  }

  lateFeeParams(): LateFeeParams {
    return brandLateFeeParams(this.snapshot.lateFeeParams);
  }

  paymentAllocationOrder(): PaymentAllocationOrder {
    return this.snapshot.paymentAllocationOrder;
  }

  allowOverpayment(): boolean {
    return this.snapshot.allowOverpayment;
  }

  defaultRules(): { missedInstallments?: number | undefined; daysOverdue?: number | undefined } {
    return { ...this.snapshot.defaultRules };
  }

  guarantorCountRequired(): number {
    return this.snapshot.guarantorCountRequired;
  }

  dueDayOfMonth(): number | undefined {
    return this.snapshot.dueDayOfMonth;
  }
}
