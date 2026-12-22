import {
  type Bps,
  type Paisa,
  addMoney,
  applyBps,
  bps,
} from './money.js';

export type PricingMethod =
  | 'fixed_installment_price'
  | 'percent_markup_total'
  | 'percent_per_month'
  | 'fixed_markup_amount';

export interface PricingInput {
  readonly cashPricePaisa: Paisa;
  readonly months: number;
}

export interface PricingParams {
  readonly fixedTotalPaisa?: Paisa;
  readonly markupBps?: Bps;
  readonly perMonthBps?: Bps;
  readonly fixedMarkupPaisa?: Paisa;
}

export interface PriceBreakdown {
  readonly cashPricePaisa: Paisa;
  readonly markupPaisa: Paisa;
  readonly totalPayablePaisa: Paisa;
}

export interface PricingStrategy {
  readonly method: PricingMethod;
  compute(input: PricingInput, params: PricingParams): PriceBreakdown;
}

function assertMonths(months: number): void {
  if (!Number.isInteger(months) || months < 1) {
    throw new Error(`months must be an integer >= 1: ${months}`);
  }
}

export class FixedInstallmentPricing implements PricingStrategy {
  readonly method = 'fixed_installment_price' as const;
  compute(i: PricingInput, p: PricingParams): PriceBreakdown {
    assertMonths(i.months);
    if (p.fixedTotalPaisa === undefined) {
      throw new Error('fixedTotalPaisa required for fixed_installment_price');
    }
    if (p.fixedTotalPaisa < i.cashPricePaisa) {
      throw new Error('fixedTotalPaisa must be >= cashPricePaisa');
    }
    return {
      cashPricePaisa: i.cashPricePaisa,
      markupPaisa: (p.fixedTotalPaisa - i.cashPricePaisa) as Paisa,
      totalPayablePaisa: p.fixedTotalPaisa,
    };
  }
}

export class PercentMarkupTotalPricing implements PricingStrategy {
  readonly method = 'percent_markup_total' as const;
  compute(i: PricingInput, p: PricingParams): PriceBreakdown {
    assertMonths(i.months);
    if (p.markupBps === undefined) {
      throw new Error('markupBps required for percent_markup_total');
    }
    const markup = applyBps(i.cashPricePaisa, p.markupBps);
    return {
      cashPricePaisa: i.cashPricePaisa,
      markupPaisa: markup,
      totalPayablePaisa: addMoney(i.cashPricePaisa, markup),
    };
  }
}

export class PercentPerMonthPricing implements PricingStrategy {
  readonly method = 'percent_per_month' as const;
  compute(i: PricingInput, p: PricingParams): PriceBreakdown {
    assertMonths(i.months);
    if (p.perMonthBps === undefined) {
      throw new Error('perMonthBps required for percent_per_month');
    }
    const totalBps = bps(p.perMonthBps * i.months);
    const markup = applyBps(i.cashPricePaisa, totalBps);
    return {
      cashPricePaisa: i.cashPricePaisa,
      markupPaisa: markup,
      totalPayablePaisa: addMoney(i.cashPricePaisa, markup),
    };
  }
}

export class FixedMarkupAmountPricing implements PricingStrategy {
  readonly method = 'fixed_markup_amount' as const;
  compute(i: PricingInput, p: PricingParams): PriceBreakdown {
    assertMonths(i.months);
    if (p.fixedMarkupPaisa === undefined) {
      throw new Error('fixedMarkupPaisa required for fixed_markup_amount');
    }
    if (p.fixedMarkupPaisa < 0) {
      throw new Error('fixedMarkupPaisa must be non-negative');
    }
    return {
      cashPricePaisa: i.cashPricePaisa,
      markupPaisa: p.fixedMarkupPaisa,
      totalPayablePaisa: addMoney(i.cashPricePaisa, p.fixedMarkupPaisa),
    };
  }
}

export const PRICING_STRATEGIES: Readonly<Record<PricingMethod, PricingStrategy>> =
  Object.freeze({
    fixed_installment_price: new FixedInstallmentPricing(),
    percent_markup_total: new PercentMarkupTotalPricing(),
    percent_per_month: new PercentPerMonthPricing(),
    fixed_markup_amount: new FixedMarkupAmountPricing(),
  });

export function pricingStrategyFor(method: PricingMethod): PricingStrategy {
  const s = PRICING_STRATEGIES[method];
  if (!s) throw new Error(`Unknown pricing method: ${method}`);
  return s;
}

export type AdvanceMode = 'none' | 'percent' | 'fixed';
export type AdvanceBase = 'cash_price' | 'total_payable';

export interface AdvanceConfig {
  readonly mode: AdvanceMode;
  readonly base: AdvanceBase;
  readonly percentBps?: Bps;
  readonly fixedPaisa?: Paisa;
  readonly minimumPaisa?: Paisa;
}

export function computeAdvance(
  breakdown: PriceBreakdown,
  cfg: AdvanceConfig,
  requestedPaisa?: Paisa,
): Paisa {
  const baseAmount =
    cfg.base === 'cash_price'
      ? breakdown.cashPricePaisa
      : breakdown.totalPayablePaisa;

  let configured: Paisa;
  if (cfg.mode === 'none') {
    configured = 0 as Paisa;
  } else if (cfg.mode === 'percent') {
    if (cfg.percentBps === undefined) {
      throw new Error('percentBps required when advance mode is percent');
    }
    configured = applyBps(baseAmount, cfg.percentBps);
  } else {
    if (cfg.fixedPaisa === undefined) {
      throw new Error('fixedPaisa required when advance mode is fixed');
    }
    configured = cfg.fixedPaisa;
  }

  const minimum = cfg.minimumPaisa ?? configured;
  const chosen = requestedPaisa ?? configured;

  if (chosen < minimum) {
    throw new Error(
      `Advance below minimum: requested ${chosen}, minimum ${minimum}`,
    );
  }
  if (chosen >= breakdown.totalPayablePaisa) {
    throw new Error(
      'Advance must be less than total payable; record a cash sale instead',
    );
  }
  return chosen;
}
