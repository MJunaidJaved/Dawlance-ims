import test from 'node:test';
import assert from 'node:assert/strict';
import { paisa } from '../src/money.js';
import { buildSchedule } from '../src/schedule.js';
import { computePlanState, evaluateDefault, type EffectivePayment } from '../src/allocation.js';
import { PlanTerms } from '../src/planTerms.js';

const NO_LATE_FEE_TERMS = PlanTerms.parse({
  pricingMethod: 'fixed_installment_price',
  pricingParams: { fixedTotalPaisa: 12_000_00 },
  months: 12,
  advance: { mode: 'none', base: 'total_payable' },
  lateFeeMethod: 'none',
  lateFeeParams: {},
  paymentAllocationOrder: 'late_fee_first',
  allowOverpayment: false,
  defaultRules: {},
  guarantorCountRequired: 0,
});

const WITH_LATE_FEE_TERMS = PlanTerms.parse({
  pricingMethod: 'fixed_installment_price',
  pricingParams: { fixedTotalPaisa: 12_000_00 },
  months: 12,
  advance: { mode: 'none', base: 'total_payable' },
  lateFeeMethod: 'fixed_per_installment',
  lateFeeParams: { perInstallmentPaisa: 500, graceDays: 0 },
  paymentAllocationOrder: 'late_fee_first',
  allowOverpayment: true,
  defaultRules: {},
  guarantorCountRequired: 0,
});

const SCHEDULE = buildSchedule({
  financedPaisa: paisa(12_000_00),
  months: 12,
  firstDueDate: '2026-01-15',
});

test('no payments: outstanding equals financed', () => {
  const s = computePlanState({
    schedule: SCHEDULE,
    payments: [],
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-14',
  });
  assert.equal(s.paidPaisa, 0);
  assert.equal(s.outstandingPaisa, 12_000_00);
  assert.equal(s.installments.length, 12);
  assert.equal(s.installments[0]?.status, 'upcoming');
  assert.equal(s.nextDueDate, '2026-01-15');
});

test('one exact payment fully pays the first installment', () => {
  const payments: EffectivePayment[] = [
    { id: '01', amountPaisa: paisa(1_000_00), createdAt: '2026-01-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule: SCHEDULE,
    payments,
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-15',
  });
  assert.equal(s.paidPaisa, 1_000_00);
  assert.equal(s.outstandingPaisa, 11_000_00);
  assert.equal(s.installments[0]?.status, 'paid');
  assert.equal(s.installments[1]?.status, 'upcoming');
  assert.equal(s.nextDueDate, '2026-02-15');
});

test('partial payment leaves first installment partial', () => {
  const payments: EffectivePayment[] = [
    { id: '01', amountPaisa: paisa(400_00), createdAt: '2026-01-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule: SCHEDULE,
    payments,
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-15',
  });
  assert.equal(s.paidPaisa, 400_00);
  assert.equal(s.outstandingPaisa, 11_600_00);
  assert.equal(s.installments[0]?.status, 'partial');
});

test('overpayment becomes excess when allowOverpayment is false (reported, not rejected)', () => {
  const payments: EffectivePayment[] = [
    { id: '01', amountPaisa: paisa(13_000_00), createdAt: '2026-01-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule: SCHEDULE,
    payments,
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-12-15',
  });
  assert.equal(s.paidPaisa, 12_000_00);
  assert.equal(s.outstandingPaisa, 0);
  assert.equal(s.excessPaisa, 1_000_00);
});

test('payments out of chronological order sort by createdAt, then id', () => {
  const payments: EffectivePayment[] = [
    { id: 'b', amountPaisa: paisa(500_00), createdAt: '2026-02-15T09:00:00Z' },
    { id: 'a', amountPaisa: paisa(1_000_00), createdAt: '2026-01-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule: SCHEDULE,
    payments,
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-02-15',
  });
  assert.equal(s.installments[0]?.status, 'paid');
  assert.equal(s.installments[1]?.paidPaisa, 500_00);
});

test('two payments with the same createdAt tie-break by id deterministically', () => {
  const same = '2026-01-15T09:00:00Z';
  const a: EffectivePayment = { id: 'a', amountPaisa: paisa(500_00), createdAt: same };
  const b: EffectivePayment = { id: 'b', amountPaisa: paisa(500_00), createdAt: same };
  const s1 = computePlanState({
    schedule: SCHEDULE,
    payments: [b, a],
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-15',
  });
  const s2 = computePlanState({
    schedule: SCHEDULE,
    payments: [a, b],
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-15',
  });
  assert.deepEqual(s1.installments, s2.installments);
});

test('two installments with the same due date tie-break by installmentNo', () => {
  const schedule = [
    { installmentNo: 2, dueDate: '2026-01-15', amountPaisa: paisa(500_00) },
    { installmentNo: 1, dueDate: '2026-01-15', amountPaisa: paisa(500_00) },
  ];
  const payments: EffectivePayment[] = [
    { id: 'p', amountPaisa: paisa(500_00), createdAt: '2026-01-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule,
    payments,
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-01-15',
  });
  const first = s.installments[0];
  assert.ok(first);
  assert.equal(first.installmentNo, 1);
  assert.equal(first.status, 'paid');
});

test("'late_fee_first' allocates to fees before principal within an installment", () => {
  const payments: EffectivePayment[] = [
    { id: '01', amountPaisa: paisa(1_000), createdAt: '2026-02-15T09:00:00Z' },
  ];
  const s = computePlanState({
    schedule: SCHEDULE,
    payments,
    terms: WITH_LATE_FEE_TERMS,
    asOf: '2026-02-15',
  });
  const first = s.installments[0];
  assert.ok(first);
  assert.equal(first.lateFeePaidPaisa, 500);
  assert.equal(first.paidPaisa, 500);
});

test('evaluateDefault flags when overdueCount reaches the rule', () => {
  const schedule = buildSchedule({
    financedPaisa: paisa(3_000_00),
    months: 3,
    firstDueDate: '2026-01-15',
  });
  const state = computePlanState({
    schedule,
    payments: [],
    terms: NO_LATE_FEE_TERMS,
    asOf: '2026-04-20',
  });
  const result = evaluateDefault(state, { missedInstallments: 3 });
  assert.equal(result.isDefaulted, true);
});
