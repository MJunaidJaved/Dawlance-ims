import test from 'node:test';
import assert from 'node:assert/strict';
import { bps, paisa } from '../src/money.js';
import {
  PRICING_STRATEGIES,
  pricingStrategyFor,
  type PricingMethod,
} from '../src/pricing.js';

const CASH = paisa(10_000_00);

test('fixed_installment_price: happy path', () => {
  const s = pricingStrategyFor('fixed_installment_price');
  const b = s.compute(
    { cashPricePaisa: CASH, months: 12 },
    { fixedTotalPaisa: paisa(12_000_00) },
  );
  assert.equal(b.cashPricePaisa, 10_000_00);
  assert.equal(b.markupPaisa, 2_000_00);
  assert.equal(b.totalPayablePaisa, 12_000_00);
});

test('fixed_installment_price: fixed total below cash price is rejected', () => {
  const s = pricingStrategyFor('fixed_installment_price');
  assert.throws(() =>
    s.compute(
      { cashPricePaisa: CASH, months: 12 },
      { fixedTotalPaisa: paisa(9_000_00) },
    ),
  );
});

test('fixed_installment_price: missing fixedTotalPaisa throws', () => {
  const s = pricingStrategyFor('fixed_installment_price');
  assert.throws(() => s.compute({ cashPricePaisa: CASH, months: 12 }, {}));
});

test('percent_markup_total: 20% markup', () => {
  const s = pricingStrategyFor('percent_markup_total');
  const b = s.compute(
    { cashPricePaisa: CASH, months: 12 },
    { markupBps: bps(2_000) },
  );
  assert.equal(b.markupPaisa, 2_000_00);
  assert.equal(b.totalPayablePaisa, 12_000_00);
});

test('percent_markup_total: missing markupBps throws', () => {
  const s = pricingStrategyFor('percent_markup_total');
  assert.throws(() => s.compute({ cashPricePaisa: CASH, months: 12 }, {}));
});

test('percent_per_month: 2% flat per month * 12 months = 24%', () => {
  const s = pricingStrategyFor('percent_per_month');
  const b = s.compute(
    { cashPricePaisa: CASH, months: 12 },
    { perMonthBps: bps(200) },
  );
  assert.equal(b.markupPaisa, 2_400_00);
  assert.equal(b.totalPayablePaisa, 12_400_00);
});

test('percent_per_month: missing perMonthBps throws', () => {
  const s = pricingStrategyFor('percent_per_month');
  assert.throws(() => s.compute({ cashPricePaisa: CASH, months: 12 }, {}));
});

test('percent_per_month: months = 0 throws', () => {
  const s = pricingStrategyFor('percent_per_month');
  assert.throws(() =>
    s.compute(
      { cashPricePaisa: CASH, months: 0 },
      { perMonthBps: bps(200) },
    ),
  );
});

test('fixed_markup_amount: adds a flat amount', () => {
  const s = pricingStrategyFor('fixed_markup_amount');
  const b = s.compute(
    { cashPricePaisa: CASH, months: 6 },
    { fixedMarkupPaisa: paisa(1_500_00) },
  );
  assert.equal(b.markupPaisa, 1_500_00);
  assert.equal(b.totalPayablePaisa, 11_500_00);
});

test('fixed_markup_amount: missing param throws', () => {
  const s = pricingStrategyFor('fixed_markup_amount');
  assert.throws(() => s.compute({ cashPricePaisa: CASH, months: 6 }, {}));
});

test('every pricing method has exactly one frozen strategy instance', () => {
  const methods: PricingMethod[] = [
    'fixed_installment_price',
    'percent_markup_total',
    'percent_per_month',
    'fixed_markup_amount',
  ];
  for (const m of methods) {
    const s = PRICING_STRATEGIES[m];
    assert.ok(s, `no strategy registered for ${m}`);
    assert.equal(s.method, m);
  }
  assert.throws(
    () => pricingStrategyFor('bogus' as PricingMethod),
    /Unknown pricing method/,
  );
});

test('every pricing strategy throws when months < 1', () => {
  for (const m of Object.keys(PRICING_STRATEGIES) as PricingMethod[]) {
    const s = pricingStrategyFor(m);
    assert.throws(
      () =>
        s.compute(
          { cashPricePaisa: CASH, months: 0 },
          {
            fixedTotalPaisa: paisa(12_000_00),
            markupBps: bps(1_000),
            perMonthBps: bps(200),
            fixedMarkupPaisa: paisa(100_00),
          },
        ),
      `${m} did not reject months=0`,
    );
  }
});
