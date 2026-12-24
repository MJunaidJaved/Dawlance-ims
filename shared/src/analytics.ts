/**
 * Pure helpers for dashboard / report screens: date-range presets, period-over-period
 * change, margin, ageing buckets, heatmap bucketing and CSV building.
 *
 * Money arrives from the API as integer paisa. Anything that combines money values
 * (profit, margin, change) is computed here so `backend` and `frontend` never do
 * money arithmetic themselves (invariant 3). No floats are produced for money.
 */
import { roundHalfUp } from './money.js';

// ── Date ranges ─────────────────────────────────────────────────────────────

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'thisMonth'
  | 'thisYear'
  | 'custom';

export const DATE_PRESETS: ReadonlyArray<{ key: DatePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'last30', label: 'Last 30 days' },
  { key: 'thisMonth', label: 'This month' },
  { key: 'thisYear', label: 'This year' },
  { key: 'custom', label: 'Custom range' },
];

export interface DateRange {
  readonly from: string; // YYYY-MM-DD inclusive
  readonly to: string; // YYYY-MM-DD inclusive
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function toUtcMs(iso: string): number {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new Error(`Invalid date (want YYYY-MM-DD): ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return fromUtcMs(toUtcMs(iso) + days * 86_400_000);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((toUtcMs(toIso) - toUtcMs(fromIso)) / 86_400_000);
}

/** Resolve a preset against `today` (YYYY-MM-DD, the shop's local date). */
export function resolveRange(preset: DatePreset, today: string, custom?: Partial<DateRange>): DateRange {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'thisMonth':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'thisYear':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'custom': {
      const from = custom?.from && isIsoDate(custom.from) ? custom.from : today;
      const to = custom?.to && isIsoDate(custom.to) ? custom.to : from;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

/** The equal-length range immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const len = daysBetween(range.from, range.to) + 1;
  const to = addDays(range.from, -1);
  return { from: addDays(to, -(len - 1)), to };
}

/** Every date in the range, inclusive. Used to zero-fill chart series. */
export function enumerateDates(range: DateRange): string[] {
  const out: string[] = [];
  const n = daysBetween(range.from, range.to);
  for (let i = 0; i <= n; i += 1) out.push(addDays(range.from, i));
  return out;
}

// ── Change / margin (basis points, integer) ─────────────────────────────────

/** Percent change in basis points; null when the previous value is zero. */
export function changeBps(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return roundHalfUp(((current - previous) * 10_000) / Math.abs(previous));
}

/** Gross profit in paisa. */
export function profitPaisa(revenuePaisa: number, costPaisa: number): number {
  return revenuePaisa - costPaisa;
}

/** Gross margin in basis points of revenue; null when there is no revenue. */
export function marginBps(revenuePaisa: number, costPaisa: number): number | null {
  if (revenuePaisa <= 0) return null;
  return roundHalfUp(((revenuePaisa - costPaisa) * 10_000) / revenuePaisa);
}

/** Share of `part` in `whole`, in basis points. */
export function shareBps(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return roundHalfUp((part * 10_000) / whole);
}

/** 1250 -> "12.5%"; integer maths only. */
export function formatBps(b: number | null): string {
  if (b === null) return '–';
  const sign = b < 0 ? '-' : '';
  const abs = Math.abs(b);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${sign}${whole}%`;
  const fracStr = frac % 10 === 0 ? String(frac / 10) : String(frac).padStart(2, '0');
  return `${sign}${whole}.${fracStr}%`;
}

// ── Ageing ──────────────────────────────────────────────────────────────────

export type AgeingBucket = '1-30' | '31-60' | '61-90' | '90+';

export const AGEING_BUCKETS: ReadonlyArray<AgeingBucket> = ['1-30', '31-60', '61-90', '90+'];

/** Bucket for a number of days overdue; null if not overdue. */
export function ageingBucket(daysOverdue: number): AgeingBucket | null {
  if (daysOverdue <= 0) return null;
  if (daysOverdue <= 30) return '1-30';
  if (daysOverdue <= 60) return '31-60';
  if (daysOverdue <= 90) return '61-90';
  return '90+';
}

// ── Time-of-day heatmap ─────────────────────────────────────────────────────

/** Pakistan Standard Time is UTC+5 all year (no DST). Timestamps are stored in UTC. */
export const SHOP_TZ_OFFSET_MINUTES = 300;

export interface HourlyRow {
  /** YYYY-MM-DDTHH, taken from the UTC created_at string */
  readonly hour_key: string;
  readonly sales_count: number;
  readonly revenue: number;
}

export interface HeatCell {
  readonly weekday: number; // 0 = Sunday
  readonly hour: number; // 0-23 local
  readonly sales: number;
  readonly revenue: number;
}

export function bucketHeatmap(rows: readonly HourlyRow[], tzOffsetMinutes = SHOP_TZ_OFFSET_MINUTES): HeatCell[] {
  const grid = new Map<number, { sales: number; revenue: number }>();
  for (const r of rows) {
    const utc = Date.parse(`${r.hour_key}:00:00Z`);
    if (Number.isNaN(utc)) continue;
    const local = new Date(utc + tzOffsetMinutes * 60_000);
    const key = local.getUTCDay() * 24 + local.getUTCHours();
    const cur = grid.get(key) ?? { sales: 0, revenue: 0 };
    cur.sales += Number(r.sales_count);
    cur.revenue += Number(r.revenue);
    grid.set(key, cur);
  }
  const out: HeatCell[] = [];
  for (const [key, v] of grid) {
    out.push({ weekday: Math.floor(key / 24), hour: key % 24, sales: v.sales, revenue: v.revenue });
  }
  return out;
}

/** Totals per local hour of day (0-23), for the "busiest hours" bar chart. */
export function hourTotals(cells: readonly HeatCell[]): Array<{ hour: number; sales: number; revenue: number }> {
  const out = Array.from({ length: 24 }, (_, hour) => ({ hour, sales: 0, revenue: 0 }));
  for (const c of cells) {
    const slot = out[c.hour];
    if (slot) {
      slot.sales += c.sales;
      slot.revenue += c.revenue;
    }
  }
  return out;
}

export function formatHour(h: number): string {
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh} ${ampm}`;
}

// ── CSV ─────────────────────────────────────────────────────────────────────

/** Integer paisa -> "1234.50" (no floats). */
export function paisaToDecimal(p: number): string {
  const neg = p < 0;
  const abs = Math.abs(Math.trunc(p));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${rupees}.${rem}`;
}

export interface CsvColumn<T> {
  readonly header: string;
  readonly value: (row: T) => string | number | null | undefined;
}

function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Spreadsheet formula-injection guard
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** RFC 4180 CSV with CRLF line endings and a UTF-8 BOM so Excel opens it correctly. */
export function toCsv<T>(columns: ReadonlyArray<CsvColumn<T>>, rows: readonly T[]): string {
  const lines = [columns.map(c => csvCell(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map(c => csvCell(c.value(r))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ── Totals ──────────────────────────────────────────────────────────────────

/** Sum of integer paisa values (report footers). */
export function sumPaisa(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Parse text typed by a person ("1500", "1,500.5") into integer paisa without floats.
 * Returns null for anything that is not a plain non-negative rupee amount with at most 2 decimals.
 */
export function parseRupeesToPaisa(text: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.replace(/,/g, '').trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}
