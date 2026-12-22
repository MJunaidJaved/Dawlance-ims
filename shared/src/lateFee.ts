import { type Paisa, type Bps, applyBps, paisa } from './money.js';

export type LateFeeMethod =
  | 'none'
  | 'fixed_per_day'
  | 'fixed_per_installment'
  | 'percent_of_overdue_per_month';

export interface LateFeeParams {
  readonly perDayPaisa?: Paisa;
  readonly perInstallmentPaisa?: Paisa;
  readonly perMonthBps?: Bps;
  readonly graceDays?: number;
  readonly capPaisa?: Paisa;
  readonly capBps?: Bps;
}

export interface LateFeeArgs {
  readonly overduePaisa: Paisa;
  readonly daysLate: number;
  readonly params: LateFeeParams;
}

export interface LateFeeStrategy {
  readonly method: LateFeeMethod;
  compute(args: LateFeeArgs): Paisa;
}

function effectiveDays(daysLate: number, grace: number | undefined): number {
  const g = grace ?? 0;
  if (!Number.isInteger(g) || g < 0) throw new Error(`graceDays must be a non-negative integer: ${g}`);
  const d = daysLate - g;
  return d > 0 ? d : 0;
}

function capped(fee: number, overdue: Paisa, params: LateFeeParams): Paisa {
  let out = fee;
  if (params.capPaisa !== undefined && out > params.capPaisa) {
    out = params.capPaisa;
  }
  if (params.capBps !== undefined) {
    const bpsCap = applyBps(overdue, params.capBps);
    if (out > bpsCap) out = bpsCap;
  }
  return paisa(out);
}

export class NoLateFee implements LateFeeStrategy {
  readonly method = 'none' as const;
  compute(): Paisa {
    return paisa(0);
  }
}

export class FixedPerDayLateFee implements LateFeeStrategy {
  readonly method = 'fixed_per_day' as const;
  compute({ overduePaisa, daysLate, params }: LateFeeArgs): Paisa {
    if (params.perDayPaisa === undefined) {
      throw new Error('perDayPaisa required for fixed_per_day');
    }
    const days = effectiveDays(daysLate, params.graceDays);
    if (days === 0 || overduePaisa <= 0) return paisa(0);
    return capped(params.perDayPaisa * days, overduePaisa, params);
  }
}

export class FixedPerInstallmentLateFee implements LateFeeStrategy {
  readonly method = 'fixed_per_installment' as const;
  compute({ overduePaisa, daysLate, params }: LateFeeArgs): Paisa {
    if (params.perInstallmentPaisa === undefined) {
      throw new Error('perInstallmentPaisa required for fixed_per_installment');
    }
    const days = effectiveDays(daysLate, params.graceDays);
    if (days === 0 || overduePaisa <= 0) return paisa(0);
    return capped(params.perInstallmentPaisa, overduePaisa, params);
  }
}

export class PercentOfOverduePerMonthLateFee implements LateFeeStrategy {
  readonly method = 'percent_of_overdue_per_month' as const;
  compute({ overduePaisa, daysLate, params }: LateFeeArgs): Paisa {
    if (params.perMonthBps === undefined) {
      throw new Error('perMonthBps required for percent_of_overdue_per_month');
    }
    const days = effectiveDays(daysLate, params.graceDays);
    if (days === 0 || overduePaisa <= 0) return paisa(0);
    const months = Math.ceil(days / 30);
    const totalBps = (params.perMonthBps * months) as Bps;
    const raw = applyBps(overduePaisa, totalBps);
    return capped(raw, overduePaisa, params);
  }
}

export const LATE_FEE_STRATEGIES: Readonly<Record<LateFeeMethod, LateFeeStrategy>> =
  Object.freeze({
    none: new NoLateFee(),
    fixed_per_day: new FixedPerDayLateFee(),
    fixed_per_installment: new FixedPerInstallmentLateFee(),
    percent_of_overdue_per_month: new PercentOfOverduePerMonthLateFee(),
  });

export function lateFeeStrategyFor(method: LateFeeMethod): LateFeeStrategy {
  const s = LATE_FEE_STRATEGIES[method];
  if (!s) throw new Error(`Unknown late fee method: ${method}`);
  return s;
}

export function computeLateFee(method: LateFeeMethod, args: LateFeeArgs): Paisa {
  return lateFeeStrategyFor(method).compute(args);
}
