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
