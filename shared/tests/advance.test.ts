import test from 'node:test';
import assert from 'node:assert/strict';
import { bps, paisa, type Paisa } from '../src/money.js';
import { computeAdvance, type PriceBreakdown } from '../src/pricing.js';

const breakdown: PriceBreakdown = {
  cashPricePaisa: paisa(10_000_00),
  markupPaisa: paisa(2_000_00),
  totalPayablePaisa: paisa(12_000_00),
};

test("mode 'none' yields zero advance", () => {
  const a = computeAdvance(breakdown, { mode: 'none', base: 'total_payable' });
  assert.equal(a, 0);
});

test("mode 'percent' of total payable", () => {
  const a = computeAdvance(breakdown, {
    mode: 'percent',
    base: 'total_payable',
    percentBps: bps(2_500),
  });
  assert.equal(a, 3_000_00);
});

test("mode 'percent' of cash price", () => {
  const a = computeAdvance(breakdown, {
    mode: 'percent',
    base: 'cash_price',
    percentBps: bps(2_000),
  });
  assert.equal(a, 2_000_00);
});

test("mode 'fixed' uses fixedPaisa", () => {
  const a = computeAdvance(breakdown, {
    mode: 'fixed',
    base: 'total_payable',
    fixedPaisa: paisa(1_500_00),
  });
  assert.equal(a, 1_500_00);
});

test('requested advance above configured is accepted', () => {
  const a = computeAdvance(
    breakdown,
    {
      mode: 'percent',
      base: 'total_payable',
      percentBps: bps(2_000),
      minimumPaisa: paisa(2_000_00),
    },
    paisa(3_000_00) as Paisa,
  );
  assert.equal(a, 3_000_00);
});

test('requested advance below minimum throws', () => {
  assert.throws(() =>
    computeAdvance(
      breakdown,
      {
        mode: 'percent',
        base: 'total_payable',
        percentBps: bps(2_000),
        minimumPaisa: paisa(2_000_00),
      },
      paisa(1_000_00),
    ),
  );
});

test('advance equal to total payable throws (should be a cash sale)', () => {
  assert.throws(() =>
    computeAdvance(
      breakdown,
      {
        mode: 'fixed',
        base: 'total_payable',
        fixedPaisa: paisa(12_000_00),
      },
    ),
  );
});

test('advance greater than total payable throws', () => {
  assert.throws(() =>
    computeAdvance(
      breakdown,
      {
        mode: 'fixed',
        base: 'total_payable',
        fixedPaisa: paisa(15_000_00),
      },
    ),
  );
});

test("mode 'percent' missing percentBps throws", () => {
  assert.throws(() =>
    computeAdvance(breakdown, { mode: 'percent', base: 'total_payable' }),
  );
});

test("mode 'fixed' missing fixedPaisa throws", () => {
  assert.throws(() =>
    computeAdvance(breakdown, { mode: 'fixed', base: 'total_payable' }),
  );
});
