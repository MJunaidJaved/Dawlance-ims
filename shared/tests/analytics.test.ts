import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveRange, previousRange, enumerateDates, addDays, changeBps, marginBps, shareBps,
  formatBps, ageingBucket, bucketHeatmap, hourTotals, paisaToDecimal, toCsv, isIsoDate,
} from '../src/analytics.js';

test('resolveRange presets', () => {
  const today = '2026-12-24';
  assert.deepEqual(resolveRange('today', today), { from: today, to: today });
  assert.deepEqual(resolveRange('yesterday', today), { from: '2026-12-23', to: '2026-12-23' });
  assert.deepEqual(resolveRange('last7', today), { from: '2026-12-18', to: today });
  assert.deepEqual(resolveRange('last30', today), { from: '2026-11-25', to: today });
  assert.deepEqual(resolveRange('thisMonth', today), { from: '2026-12-01', to: today });
  assert.deepEqual(resolveRange('thisYear', today), { from: '2026-01-01', to: today });
});

test('custom range swaps reversed dates and falls back on invalid', () => {
  assert.deepEqual(resolveRange('custom', '2026-12-24', { from: '2026-12-10', to: '2026-12-01' }), { from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(resolveRange('custom', '2026-12-24', { from: 'nope' }), { from: '2026-12-24', to: '2026-12-24' });
});

test('previousRange is the equal-length range before', () => {
  assert.deepEqual(previousRange({ from: '2026-12-18', to: '2026-12-24' }), { from: '2026-12-11', to: '2026-12-17' });
  assert.deepEqual(previousRange({ from: '2026-12-24', to: '2026-12-24' }), { from: '2026-12-23', to: '2026-12-23' });
});

test('date helpers cross month/year/leap boundaries', () => {
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(enumerateDates({ from: '2026-12-30', to: '2027-01-02' }).length, 4);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('2026-02-28'), true);
});

test('changeBps / marginBps / shareBps use integer basis points', () => {
  assert.equal(changeBps(150, 100), 5000);
  assert.equal(changeBps(50, 100), -5000);
  assert.equal(changeBps(10, 0), null);
  assert.equal(marginBps(10000, 7500), 2500);
  assert.equal(marginBps(0, 0), null);
  assert.equal(marginBps(10000, 12000), -2000);
  assert.equal(shareBps(1, 3), 3333);
  assert.equal(shareBps(1, 0), 0);
});

test('formatBps', () => {
  assert.equal(formatBps(1250), '12.5%');
  assert.equal(formatBps(1200), '12%');
  assert.equal(formatBps(1205), '12.05%');
  assert.equal(formatBps(-5000), '-50%');
  assert.equal(formatBps(null), '–');
});

test('ageingBucket', () => {
  assert.equal(ageingBucket(0), null);
  assert.equal(ageingBucket(1), '1-30');
  assert.equal(ageingBucket(30), '1-30');
  assert.equal(ageingBucket(31), '31-60');
  assert.equal(ageingBucket(90), '61-90');
  assert.equal(ageingBucket(91), '90+');
});

test('bucketHeatmap shifts UTC to Pakistan time (UTC+5) and crosses midnight', () => {
  // 2026-12-24 is a Thursday. 20:00 UTC -> 01:00 Friday local.
  const cells = bucketHeatmap([
    { hour_key: '2026-12-24T20', sales_count: 2, revenue: 500 },
    { hour_key: '2026-12-24T06', sales_count: 1, revenue: 100 },
  ]);
  const fri = cells.find(c => c.weekday === 5 && c.hour === 1);
  const thu = cells.find(c => c.weekday === 4 && c.hour === 11);
  assert.equal(fri?.sales, 2);
  assert.equal(thu?.revenue, 100);
  const totals = hourTotals(cells);
  assert.equal(totals[1]!.sales, 2);
  assert.equal(totals[11]!.sales, 1);
});

test('paisaToDecimal has no float artefacts', () => {
  assert.equal(paisaToDecimal(0), '0.00');
  assert.equal(paisaToDecimal(5), '0.05');
  assert.equal(paisaToDecimal(123456), '1234.56');
  assert.equal(paisaToDecimal(-250), '-2.50');
});

test('toCsv quotes, guards formulas, adds BOM and CRLF', () => {
  const csv = toCsv([{ header: 'Name', value: (r: { n: string; v: number }) => r.n }, { header: 'V', value: r => r.v }],
    [{ n: 'a,b', v: 1 }, { n: '=SUM(A1)', v: -2 }, { n: 'say "hi"', v: 3 }]);
  assert.ok(csv.startsWith('\uFEFFName,V\r\n'));
  assert.ok(csv.includes('"a,b",1'));
  assert.ok(csv.includes("'=SUM(A1),-2"));
  assert.ok(csv.includes('"say ""hi""",3'));
});

import { sumPaisa } from '../src/analytics.js';
test('sumPaisa adds integers exactly', () => {
  assert.equal(sumPaisa([]), 0);
  assert.equal(sumPaisa([10, 20, -5]), 25);
});

import { parseRupeesToPaisa } from '../src/analytics.js';
test('parseRupeesToPaisa is exact and strict', () => {
  assert.equal(parseRupeesToPaisa('1500'), 150000);
  assert.equal(parseRupeesToPaisa('1,500.5'), 150050);
  assert.equal(parseRupeesToPaisa('0.07'), 7);
  assert.equal(parseRupeesToPaisa('19.99'), 1999);
  assert.equal(parseRupeesToPaisa(''), null);
  assert.equal(parseRupeesToPaisa('-5'), null);
  assert.equal(parseRupeesToPaisa('1.234'), null);
  assert.equal(parseRupeesToPaisa('abc'), null);
});
