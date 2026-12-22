import { type Paisa, paisa } from './money.js';
import { type ScheduleRow, parseDate } from './schedule.js';
import { type PlanTerms } from './planTerms.js';
import { computeLateFee, type LateFeeParams } from './lateFee.js';

export type InstallmentStatus = 'paid' | 'partial' | 'due' | 'overdue' | 'upcoming';

export interface EffectivePayment {
  readonly id: string;
  readonly amountPaisa: Paisa;
  readonly createdAt: string;
}

export interface InstallmentState {
  readonly installmentNo: number;
  readonly dueDate: string;
  readonly amountPaisa: Paisa;
  readonly paidPaisa: Paisa;
  readonly lateFeePaisa: Paisa;
  readonly lateFeePaidPaisa: Paisa;
  readonly status: InstallmentStatus;
  readonly daysLate: number;
}

export interface PlanState {
  readonly paidPaisa: Paisa;
  readonly outstandingPaisa: Paisa;
  readonly lateFeeAccruedPaisa: Paisa;
  readonly lateFeePaidPaisa: Paisa;
  readonly installments: readonly InstallmentState[];
  readonly overdueCount: number;
  readonly nextDueDate: string | null;
  readonly isDefaulted: boolean;
  readonly excessPaisa: Paisa;
}

export interface AllocatePaymentsArgs {
  readonly schedule: readonly ScheduleRow[];
  readonly payments: readonly EffectivePayment[];
  readonly terms: PlanTerms;
  readonly asOf: string;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = parseDate(fromIso);
  const b = parseDate(toIso);
  const aUtc = Date.UTC(a.year, a.month - 1, a.day);
  const bUtc = Date.UTC(b.year, b.month - 1, b.day);
  return Math.floor((bUtc - aUtc) / 86_400_000);
}

export function computePlanState(args: AllocatePaymentsArgs): PlanState {
  const { schedule, payments, terms, asOf } = args;
  const sorted = [...schedule].sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return a.installmentNo - b.installmentNo;
  });

  const installments = sorted.map<{
    installmentNo: number;
    dueDate: string;
    amountPaisa: number;
    paidPaisa: number;
    lateFeePaisa: number;
    lateFeePaidPaisa: number;
    daysLate: number;
  }>(r => ({
    installmentNo: r.installmentNo,
    dueDate: r.dueDate,
    amountPaisa: r.amountPaisa,
    paidPaisa: 0,
    lateFeePaisa: 0,
    lateFeePaidPaisa: 0,
    daysLate: Math.max(0, daysBetween(r.dueDate, asOf)),
  }));

  const lateFeeParams: LateFeeParams = terms.lateFeeParams();

  for (const ins of installments) {
    const unpaid = ins.amountPaisa - ins.paidPaisa;
    if (unpaid <= 0) {
      ins.lateFeePaisa = 0;
      continue;
    }
    ins.lateFeePaisa = computeLateFee(terms.lateFeeMethod(), {
      overduePaisa: paisa(unpaid),
      daysLate: ins.daysLate,
      params: lateFeeParams,
    });
  }

  const sortedPayments = [...payments].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const order = terms.paymentAllocationOrder();
  let excess = 0;

  for (const p of sortedPayments) {
    let rem = p.amountPaisa as number;
    for (const ins of installments) {
      if (rem <= 0) break;
      const dueFee = ins.lateFeePaisa - ins.lateFeePaidPaisa;
      const duePrincipal = ins.amountPaisa - ins.paidPaisa;
      if (dueFee <= 0 && duePrincipal <= 0) continue;

      if (order === 'late_fee_first' && dueFee > 0) {
        const take = Math.min(rem, dueFee);
        ins.lateFeePaidPaisa += take;
        rem -= take;
        if (rem <= 0) break;
      }
      if (duePrincipal > 0) {
        const take = Math.min(rem, duePrincipal);
        ins.paidPaisa += take;
        rem -= take;
        if (rem <= 0) break;
      }
      if (order === 'principal_first' && dueFee > 0) {
        const take = Math.min(rem, dueFee);
        ins.lateFeePaidPaisa += take;
        rem -= take;
      }
    }
    if (rem > 0) excess += rem;
  }

  let paidTotal = 0;
  let feeTotal = 0;
  let feePaidTotal = 0;
  let outstandingPrincipal = 0;
  let overdueCount = 0;
  let nextDueDate: string | null = null;

  const states: InstallmentState[] = installments.map(ins => {
    paidTotal += ins.paidPaisa;
    feeTotal += ins.lateFeePaisa;
    feePaidTotal += ins.lateFeePaidPaisa;
    const remainingPrincipal = ins.amountPaisa - ins.paidPaisa;
    outstandingPrincipal += remainingPrincipal;
    const status = statusOf(ins, asOf);
    if ((status === 'overdue' || status === 'partial') && ins.daysLate > 0 && remainingPrincipal > 0) {
      overdueCount += 1;
    }
    if (nextDueDate === null && remainingPrincipal > 0) nextDueDate = ins.dueDate;
    return {
      installmentNo: ins.installmentNo,
      dueDate: ins.dueDate,
      amountPaisa: paisa(ins.amountPaisa),
      paidPaisa: paisa(ins.paidPaisa),
      lateFeePaisa: paisa(ins.lateFeePaisa),
      lateFeePaidPaisa: paisa(ins.lateFeePaidPaisa),
      status,
      daysLate: ins.daysLate,
    };
  });

  const outstandingFees = feeTotal - feePaidTotal;
  const outstanding = outstandingPrincipal + outstandingFees;

  return {
    paidPaisa: paisa(paidTotal),
    outstandingPaisa: paisa(outstanding),
    lateFeeAccruedPaisa: paisa(feeTotal),
    lateFeePaidPaisa: paisa(feePaidTotal),
    installments: states,
    overdueCount,
    nextDueDate,
    isDefaulted: false,
    excessPaisa: paisa(excess),
  };
}

function statusOf(
  ins: { amountPaisa: number; paidPaisa: number; dueDate: string; daysLate: number },
  asOf: string,
): InstallmentStatus {
  const remaining = ins.amountPaisa - ins.paidPaisa;
  if (remaining <= 0) return 'paid';
  if (ins.paidPaisa > 0) return 'partial';
  if (ins.dueDate > asOf) return 'upcoming';
  if (ins.dueDate === asOf) return 'due';
  return 'overdue';
}

export function evaluateDefault(
  state: PlanState,
  rules: { missedInstallments?: number; daysOverdue?: number },
): { isDefaulted: boolean; reason?: string } {
  if (rules.missedInstallments !== undefined && state.overdueCount >= rules.missedInstallments) {
    return { isDefaulted: true, reason: `overdueCount ${state.overdueCount} >= ${rules.missedInstallments}` };
  }
  if (rules.daysOverdue !== undefined && state.installments.length > 0) {
    const maxDaysLate = state.installments
      .filter(i => i.status === 'overdue' || i.status === 'partial')
      .reduce((m, i) => (i.daysLate > m ? i.daysLate : m), 0);
    if (maxDaysLate >= rules.daysOverdue) {
      return { isDefaulted: true, reason: `daysOverdue ${maxDaysLate} >= ${rules.daysOverdue}` };
    }
  }
  return { isDefaulted: false };
}

