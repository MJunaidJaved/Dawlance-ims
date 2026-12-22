import test from 'node:test';
import assert from 'node:assert/strict';
import { paisa } from '../src/money.js';
import {
  addMonthsClamped,
  buildSchedule,
  isLeapYear,
  parseDate,
} from '../src/schedule.js';

test('parseDate accepts YYYY-MM-DD and rejects bad shapes', () => {
  assert.deepEqual(parseDate('2026-01-15'), { year: 2026, month: 1, day: 15 });
  assert.throws(() => parseDate('2026-13-01'));
  assert.throws(() => parseDate('2026-02-30'));
  assert.throws(() => parseDate('not a date'));
});

test('isLeapYear', () => {
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2026), false);
});

test('addMonthsClamped clamps day 31 to end of shorter months', () => {
  assert.equal(addMonthsClamped({ year: 2026, month: 1 }, 1, 31), '2026-02-28');
  assert.equal(addMonthsClamped({ year: 2024, month: 1 }, 1, 31), '2024-02-29');
  assert.equal(addMonthsClamped({ year: 2026, month: 1 }, 2, 31), '2026-03-31');
  assert.equal(addMonthsClamped({ year: 2026, month: 3 }, 1, 31), '2026-04-30');
  assert.equal(addMonthsClamped({ year: 2026, month: 12 }, 1, 15), '2027-01-15');
});

test('buildSchedule: 1 month, exact', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(100_00),
    months: 1,
    firstDueDate: '2026-02-01',
  });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    installmentNo: 1,
    dueDate: '2026-02-01',
    amountPaisa: 100_00,
  });
});

test('buildSchedule: 12 months, perfectly divisible', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(12_000_00),
    months: 12,
    firstDueDate: '2026-01-15',
  });
  assert.equal(rows.length, 12);
  for (const r of rows) assert.equal(r.amountPaisa, 1_000_00);
  assert.equal(
    rows.reduce((s, r) => s + r.amountPaisa, 0),
    12_000_00,
  );
});

test('buildSchedule: remainder lands on the last installment', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(10_000_01),
    months: 3,
    firstDueDate: '2026-01-01',
  });
  assert.equal(rows[0]?.amountPaisa, 3_333_33);
  assert.equal(rows[1]?.amountPaisa, 3_333_33);
  assert.equal(rows[2]?.amountPaisa, 3_333_35);
  assert.equal(
    rows.reduce((s, r) => s + r.amountPaisa, 0),
    10_000_01,
  );
});

test('buildSchedule: 9_200_000 over 12 months — sum exact, remainder on last', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(9_200_000),
    months: 12,
    firstDueDate: '2026-01-15',
  });
  const base = Math.floor(9_200_000 / 12);
  const last = 9_200_000 - base * 11;
  for (let i = 0; i < 11; i++) assert.equal(rows[i]?.amountPaisa, base);
  assert.equal(rows[11]?.amountPaisa, last);
  assert.equal(
    rows.reduce((s, r) => s + r.amountPaisa, 0),
    9_200_000,
  );
});

test('buildSchedule: due day 31 across February (non-leap)', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(300_00),
    months: 3,
    firstDueDate: '2026-01-31',
  });
  assert.equal(rows[0]?.dueDate, '2026-01-31');
  assert.equal(rows[1]?.dueDate, '2026-02-28');
  assert.equal(rows[2]?.dueDate, '2026-03-31');
});

test('buildSchedule: due day 29 in leap-year February', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(300_00),
    months: 3,
    firstDueDate: '2024-01-29',
  });
  assert.equal(rows[0]?.dueDate, '2024-01-29');
  assert.equal(rows[1]?.dueDate, '2024-02-29');
  assert.equal(rows[2]?.dueDate, '2024-03-29');
});

test('buildSchedule with fixedInstallmentPaisa: last installment is smaller', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(10_000_00),
    fixedInstallmentPaisa: paisa(3_000_00),
    firstDueDate: '2026-01-15',
  });
  assert.equal(rows.length, 4);
  assert.equal(rows[0]?.amountPaisa, 3_000_00);
  assert.equal(rows[1]?.amountPaisa, 3_000_00);
  assert.equal(rows[2]?.amountPaisa, 3_000_00);
  assert.equal(rows[3]?.amountPaisa, 1_000_00);
  assert.equal(
    rows.reduce((s, r) => s + r.amountPaisa, 0),
    10_000_00,
  );
});

test('buildSchedule with fixedInstallmentPaisa that divides exactly', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(9_000_00),
    fixedInstallmentPaisa: paisa(3_000_00),
    firstDueDate: '2026-01-15',
  });
  assert.equal(rows.length, 3);
  for (const r of rows) assert.equal(r.amountPaisa, 3_000_00);
});

test('buildSchedule: months and fixedInstallmentPaisa together is rejected', () => {
  assert.throws(() =>
    buildSchedule({
      financedPaisa: paisa(1_000_00),
      months: 3,
      fixedInstallmentPaisa: paisa(500_00),
      firstDueDate: '2026-01-15',
    }),
  );
});

test('buildSchedule: neither months nor fixedInstallmentPaisa throws', () => {
  assert.throws(() =>
    buildSchedule({
      financedPaisa: paisa(1_000_00),
      firstDueDate: '2026-01-15',
    }),
  );
});

test('buildSchedule: months = 0 throws', () => {
  assert.throws(() =>
    buildSchedule({
      financedPaisa: paisa(1_000_00),
      months: 0,
      firstDueDate: '2026-01-15',
    }),
  );
});

test('buildSchedule: dueDayOfMonth overrides the first-due day', () => {
  const rows = buildSchedule({
    financedPaisa: paisa(200_00),
    months: 2,
    firstDueDate: '2026-01-05',
    dueDayOfMonth: 20,
  });
  assert.equal(rows[0]?.dueDate, '2026-01-05');
  assert.equal(rows[1]?.dueDate, '2026-02-20');
});
