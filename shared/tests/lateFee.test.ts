import test from 'node:test';
import assert from 'node:assert/strict';
import { bps, paisa } from '../src/money.js';
import { computeLateFee, lateFeeStrategyFor } from '../src/lateFee.js';

const OVERDUE = paisa(10_000_00);

test("method 'none' always yields zero", () => {
  assert.equal(
    computeLateFee('none', { overduePaisa: OVERDUE, daysLate: 100, params: {} }),
    0,
  );
});

test('inside grace yields zero', () => {
  assert.equal(
    computeLateFee('fixed_per_day', {
      overduePaisa: OVERDUE,
      daysLate: 5,
      params: { perDayPaisa: paisa(100), graceDays: 5 },
    }),
    0,
  );
});

test('one day past grace: fixed_per_day', () => {
  assert.equal(
    computeLateFee('fixed_per_day', {
      overduePaisa: OVERDUE,
      daysLate: 6,
      params: { perDayPaisa: paisa(100), graceDays: 5 },
    }),
    100,
  );
});

test('fixed_per_day: cap paisa limits the fee', () => {
  assert.equal(
    computeLateFee('fixed_per_day', {
      overduePaisa: OVERDUE,
      daysLate: 100,
      params: { perDayPaisa: paisa(100), graceDays: 0, capPaisa: paisa(5_000) },
    }),
    5_000,
  );
});

test('fixed_per_installment yields its flat amount past grace', () => {
  assert.equal(
    computeLateFee('fixed_per_installment', {
      overduePaisa: OVERDUE,
      daysLate: 10,
      params: { perInstallmentPaisa: paisa(500), graceDays: 3 },
    }),
    500,
  );
});

test('percent_of_overdue_per_month charges per month (ceil of days/30)', () => {
  assert.equal(
    computeLateFee('percent_of_overdue_per_month', {
      overduePaisa: OVERDUE,
      daysLate: 31,
      params: { perMonthBps: bps(500), graceDays: 0 },
    }),
    100_000,
  );
});

test('percent_of_overdue_per_month: capBps limits as a percentage of overdue', () => {
  assert.equal(
    computeLateFee('percent_of_overdue_per_month', {
      overduePaisa: OVERDUE,
      daysLate: 365,
      params: { perMonthBps: bps(500), graceDays: 0, capBps: bps(1_000) },
    }),
    100_000,
  );
});

test('percent_of_overdue_per_month with zero overdue yields zero', () => {
  assert.equal(
    computeLateFee('percent_of_overdue_per_month', {
      overduePaisa: paisa(0),
      daysLate: 30,
      params: { perMonthBps: bps(500), graceDays: 0 },
    }),
    0,
  );
});

test('fixed_per_day: missing param throws', () => {
  assert.throws(() =>
    computeLateFee('fixed_per_day', {
      overduePaisa: OVERDUE,
      daysLate: 5,
      params: {},
    }),
  );
});

test('lateFeeStrategyFor returns the right method tag', () => {
  assert.equal(lateFeeStrategyFor('none').method, 'none');
  assert.equal(lateFeeStrategyFor('fixed_per_day').method, 'fixed_per_day');
});
