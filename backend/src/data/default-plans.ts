import { v5 as uuidv5 } from 'uuid';

/**
 * Starting-point plan templates, created only when the owner asks ("Add standard plans" on the sale screen).
 * They carry NO invented business terms: no markup, no required advance, no late fee, no guarantor. They exist so the
 * sale screen has plans to choose from; the owner edits the real terms later. Ids are derived from the key, so the
 * shop PC and the website create the very same rows and syncing them never makes duplicates.
 */
const NAMESPACE = 'c1d3a6a0-4f6e-5b1a-9d52-7a1e0f3b8c24';

export interface DefaultPlan {
  readonly key: string;
  readonly name: string;
  readonly saleType: 'credit' | 'installment';
  readonly installments: number | null;
  readonly creditDays: number | null;
}

export const DEFAULT_PLANS: readonly DefaultPlan[] = [
  { key: 'credit-30', name: 'Credit — 30 days', saleType: 'credit', installments: null, creditDays: 30 },
  { key: 'installment-3', name: '3 Months', saleType: 'installment', installments: 3, creditDays: null },
  { key: 'installment-6', name: '6 Months', saleType: 'installment', installments: 6, creditDays: null },
  { key: 'installment-12', name: '12 Months', saleType: 'installment', installments: 12, creditDays: null },
];

export const defaultPlanId = (key: string): string => uuidv5(`plan-template:${key}`, NAMESPACE);
