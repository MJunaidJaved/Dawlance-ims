import { type DateRange, enumerateDates, daysBetween } from '@dawlance/shared';
import type { DailyRow } from '@/types/analytics.js';
import type { Point } from '@/components/charts/Charts.js';
import { formatDate, formatShortDate } from '@/utils/format.js';

export const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash', bank: 'Bank transfer', jazzcash: 'JazzCash', easypaisa: 'Easypaisa', bank_card: 'Card',
};
export const PURPOSE_LABELS: Record<string, string> = {
  cash_sale: 'Cash sale', advance: 'Advance', installment: 'Installment', credit: 'Credit payment',
  late_fee: 'Late fee', early_settlement: 'Early settlement', bank_installment_settlement: 'Bank settlement',
};
export const SALE_TYPE_NAMES: Record<string, string> = {
  cash: 'Cash', credit: 'Credit (udhaar)', installment: 'Installment (qist)', bank_installment: 'Bank installment',
};
export const MOVEMENT_LABELS: Record<string, string> = {
  opening: 'Opening stock', purchase: 'Purchase', sale: 'Sale', sale_return: 'Sale return',
  transfer_out: 'Transfer out', transfer_in: 'Transfer in', repossession: 'Repossession',
  damage: 'Damage', adjustment: 'Adjustment', return_to_supplier: 'Return to supplier', reversal: 'Reversal',
};

const MAX_DAILY_POINTS = 92;

/**
 * Zero-filled series over `range` for one metric. Up to ~3 months it plots every day;
 * longer ranges are summed per calendar month so the chart stays readable.
 */
export function buildSeries(rows: readonly DailyRow[], range: DateRange, pick: (r: DailyRow) => number): Point[] {
  const byDate = new Map(rows.map(r => [r.date, r]));
  if (daysBetween(range.from, range.to) + 1 <= MAX_DAILY_POINTS) {
    return enumerateDates(range).map(d => {
      const r = byDate.get(d);
      return { label: formatShortDate(d), sub: formatDate(d), value: r ? pick(r) : 0 };
    });
  }
  const months = new Map<string, number>();
  for (const d of enumerateDates(range)) months.set(d.slice(0, 7), 0);
  for (const r of rows) months.set(r.date.slice(0, 7), (months.get(r.date.slice(0, 7)) ?? 0) + pick(r));
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return [...months].map(([k, v]) => {
    const [y, m] = k.split('-');
    const label = `${names[parseInt(m!, 10) - 1]} ${y!.slice(2)}`;
    return { label, sub: `${names[parseInt(m!, 10) - 1]} ${y}`, value: v };
  });
}

export function daysSince(iso: string | null, asOf: string): number | null {
  return iso ? daysBetween(iso.slice(0, 10), asOf) : null;
}
