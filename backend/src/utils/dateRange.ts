import { ValidationError } from './AppError.js';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Longest range a report may span; protects the DB from an accidental decade-wide scan. */
const MAX_RANGE_DAYS = 3660;

export function parseRange(
  from: unknown, to: unknown, today: string,
): { from: string; to: string } {
  const f = typeof from === 'string' && from !== '' ? from : today;
  const t = typeof to === 'string' && to !== '' ? to : f;
  if (!isIsoDate(f) || !isIsoDate(t)) {
    throw new ValidationError('INVALID_DATE', 'Dates must be real calendar dates in YYYY-MM-DD format');
  }
  if (f > t) throw new ValidationError('INVALID_RANGE', 'The start date must not be after the end date');
  const days = Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000);
  if (days > MAX_RANGE_DAYS) throw new ValidationError('RANGE_TOO_LARGE', 'Choose a range of 10 years or less');
  return { from: f, to: t };
}

/**
 * The shop runs on Pakistan Standard Time (UTC+5, no daylight saving). Timestamps are stored in UTC,
 * so "the day 2026-12-22" is the UTC window [2026-12-21T19:00Z, 2026-12-22T19:00Z).
 * Mirrors SHOP_TZ_OFFSET_MINUTES in @dawlance/shared; duplicated because the web API cannot load the workspace package.
 */
export const SHOP_UTC_OFFSET_MINUTES = 300;

/** The shop's current calendar date (YYYY-MM-DD). */
export function shopToday(nowMs: number): string {
  return new Date(nowMs + SHOP_UTC_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** UTC timestamp window `[start, end)` covering the shop days `from`..`to` inclusive. Compare as ISO text. */
export function utcWindow(from: string, to: string): { start: string; end: string } {
  const offsetMs = SHOP_UTC_OFFSET_MINUTES * 60_000;
  return {
    start: new Date(Date.parse(`${from}T00:00:00Z`) - offsetMs).toISOString(),
    end: new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000 - offsetMs).toISOString(),
  };
}

/** `iso` (YYYY-MM-DD) shifted by `days`, as YYYY-MM-DD. */
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function parseLimit(v: unknown, def: number, max: number): number {
  const n = typeof v === 'string' ? Number.parseInt(v, 10) : Number.NaN;
  if (!Number.isFinite(n) || n < 1) return def;
  return Math.min(n, max);
}

export function parseOffset(v: unknown): number {
  const n = typeof v === 'string' ? Number.parseInt(v, 10) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function optionalId(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[A-Za-z0-9_-]+$/.test(v) ? v : undefined;
}
