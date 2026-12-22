import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paisa,
  bps,
  addMoney,
  subMoney,
  mulMoney,
  applyBps,
  roundHalfUp,
  fromRupees,
  toRupees,
  formatPKR,
} from '../src/money.js';

test('paisa() rejects non-integers', () => {
  assert.throws(() => paisa(1.5));
  assert.throws(() => paisa(Number.NaN));
  assert.throws(() => paisa(Number.POSITIVE_INFINITY));
});

test('paisa() accepts integers including zero and negatives', () => {
  assert.equal(paisa(0), 0);
  assert.equal(paisa(100), 100);
  assert.equal(paisa(-500), -500);
});

test('roundHalfUp rounds .5 away from zero symmetrically', () => {
  assert.equal(roundHalfUp(0.5), 1);
  assert.equal(roundHalfUp(-0.5), -1);
  assert.equal(roundHalfUp(2.5), 3);
  assert.equal(roundHalfUp(-2.5), -3);
  assert.equal(roundHalfUp(0), 0);
});

test('bps() rejects non-integers and negatives', () => {
  assert.throws(() => bps(1.5));
  assert.throws(() => bps(-1));
  assert.equal(bps(0), 0);
  assert.equal(bps(10_000), 10_000);
});

test('addMoney / subMoney preserve the brand and are exact on integers', () => {
  const a = paisa(100);
  const b = paisa(45);
  assert.equal(addMoney(a, b), 145);
  assert.equal(subMoney(a, b), 55);
  assert.equal(subMoney(b, a), -55);
});

test('mulMoney uses half-up rounding', () => {
  assert.equal(mulMoney(paisa(100), 0.1), 10);
  assert.equal(mulMoney(paisa(1), 0.5), 1);
  assert.equal(mulMoney(paisa(-1), 0.5), -1);
});

test('applyBps rounds at exactly .5', () => {
  assert.equal(applyBps(paisa(100), bps(50)), 1);
  assert.equal(applyBps(paisa(1), bps(5_000)), 1);
  assert.equal(applyBps(paisa(3), bps(5_000)), 2);
});

test('applyBps at a zero rate returns zero', () => {
  assert.equal(applyBps(paisa(9_999_999_999), bps(0)), 0);
});

test('applyBps is safe at the largest realistic amount (10 million rupees)', () => {
  const tenMillionRupeesPaisa = paisa(1_000_000_000);
  const twelvePercent = bps(1_200);
  assert.equal(applyBps(tenMillionRupeesPaisa, twelvePercent), 120_000_000);
});

test('fromRupees / toRupees roundtrip', () => {
  assert.equal(fromRupees(1), 100);
  assert.equal(fromRupees(1.5), 150);
  assert.equal(toRupees(paisa(12_345)), 123.45);
});

test('formatPKR uses Indian grouping and two decimal places', () => {
  assert.equal(formatPKR(paisa(0)), 'Rs 0.00');
  assert.equal(formatPKR(paisa(50)), 'Rs 0.50');
  assert.equal(formatPKR(paisa(100)), 'Rs 1.00');
  assert.equal(formatPKR(paisa(123_45)), 'Rs 123.45');
  assert.equal(formatPKR(paisa(1_15_000_00)), 'Rs 1,15,000.00');
  assert.equal(formatPKR(paisa(1_00_00_000_00)), 'Rs 1,00,00,000.00');
  assert.equal(formatPKR(paisa(-123_45)), '-Rs 123.45');
});
