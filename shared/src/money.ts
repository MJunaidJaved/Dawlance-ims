import { BPS_PER_UNIT, PAISA_PER_RUPEE } from './constants.js';

export type Paisa = number & { readonly __brand: 'Paisa' };
export type Bps = number & { readonly __brand: 'Bps' };

export const roundHalfUp = (n: number): number =>
  n < 0 ? -Math.round(-n) : Math.round(n);

export function paisa(n: number): Paisa {
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(`Money must be an integer paisa value: ${n}`);
  }
  return n as Paisa;
}

export function bps(n: number): Bps {
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(`Basis points must be an integer: ${n}`);
  }
  if (n < 0) {
    throw new Error(`Basis points must be non-negative: ${n}`);
  }
  return n as Bps;
}

export const ZERO_PAISA = 0 as Paisa;
export const ZERO_BPS = 0 as Bps;

export const addMoney = (a: Paisa, b: Paisa): Paisa => (a + b) as Paisa;
export const subMoney = (a: Paisa, b: Paisa): Paisa => (a - b) as Paisa;
export const mulMoney = (a: Paisa, k: number): Paisa => paisa(roundHalfUp(a * k));
export const divMoney = (a: Paisa, k: number): Paisa => paisa(Math.floor(a / k));
export const maxMoney = (a: Paisa, b: Paisa): Paisa => (a > b ? a : b);
export const minMoney = (a: Paisa, b: Paisa): Paisa => (a < b ? a : b);
export const cmpMoney = (a: Paisa, b: Paisa): -1 | 0 | 1 =>
  a < b ? -1 : a > b ? 1 : 0;

export const fromRupees = (r: number): Paisa => paisa(roundHalfUp(r * PAISA_PER_RUPEE));
export const toRupees = (p: Paisa): number => p / PAISA_PER_RUPEE;

export const applyBps = (amount: Paisa, rate: Bps): Paisa =>
  paisa(roundHalfUp((amount * rate) / BPS_PER_UNIT));

export function formatPKR(p: Paisa): string {
  const neg = p < 0;
  const abs = Math.abs(p);
  const rupees = Math.floor(abs / PAISA_PER_RUPEE);
  const paise = abs % PAISA_PER_RUPEE;
  const rupeeStr = formatIndianGrouping(rupees);
  const paiseStr = paise.toString().padStart(2, '0');
  return `${neg ? '-' : ''}Rs ${rupeeStr}.${paiseStr}`;
}

function formatIndianGrouping(n: number): string {
  const s = n.toString();
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const groups: string[] = [];
  let i = rest.length;
  while (i > 2) {
    groups.unshift(rest.slice(i - 2, i));
    i -= 2;
  }
  if (i > 0) groups.unshift(rest.slice(0, i));
  return `${groups.join(',')},${last3}`;
}
