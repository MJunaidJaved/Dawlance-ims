/**
 * Whole-paisa arithmetic for the web API. The Vercel build cannot load the `@dawlance/shared` workspace package at
 * runtime, so these mirror shared/src/money.ts exactly; tests/web-money.test.ts proves they stay identical.
 */
export type Paisa = number & { readonly __brand: 'Paisa' };

export function paisa(n: number): Paisa {
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new Error(`Money must be an integer paisa value: ${n}`);
  return n as Paisa;
}
export const addMoney = (a: Paisa, b: Paisa): Paisa => (a + b) as Paisa;
export const subMoney = (a: Paisa, b: Paisa): Paisa => (a - b) as Paisa;
const roundHalfUp = (n: number): number => (n < 0 ? -Math.round(-n) : Math.round(n));
export const mulMoney = (a: Paisa, k: number): Paisa => paisa(roundHalfUp(a * k));
