// A split's lines against its amount, one rule for both views. Sums are taken in whole minor units, so no amount is
// too large to add up exactly: YNAB 4 rounds the lines' sum, then the difference, which is
// this rule wherever floating point keeps up with it, and the stricter answer where it doesn't.
import type { Currency } from '../budget/model';
import { fromUnits, unitsOf } from './amount';

type Digits = Pick<Currency, 'digits'>;

export interface Split {
  /** What each line comes to; a blank line takes what is left when it is the only blank one, else NaN. */
  amounts: number[];
  /** What is still to assign to the lines, 0 when they add up. */
  remaining: number;
  balanced: boolean;
}

/**
 * The lines (`null` for a blank one, NaN for one that isn't an amount) against `total`, both signed (negative for
 * money out).
 */
export function splitOf(total: number, lines: readonly (number | null)[], currency: Digits): Split {
  const d = currency.digits;
  const typed = lines.filter((l): l is number => l !== null);
  const blanks = lines.length - typed.length;
  const known = Number.isFinite(total) && typed.every(Number.isFinite);
  const left = known ? unitsOf(total, d) - typed.reduce((sum, l) => sum + unitsOf(l, d), 0) : NaN;
  const amounts = lines.map((l) =>
    l !== null ? (Number.isFinite(l) ? fromUnits(unitsOf(l, d), d) : NaN) : blanks === 1 ? fromUnits(left, d) : NaN,
  );
  const remaining = blanks === 1 && known ? 0 : fromUnits(left, d);
  return { amounts, remaining, balanced: lines.length > 0 && amounts.every(Number.isFinite) && remaining === 0 };
}

/** Whether lines with nothing blank add up to `total`. */
export function balanced(total: number, lines: readonly number[], currency: Digits): boolean {
  return splitOf(total, lines, currency).balanced;
}

/** What is still to assign to lines with nothing blank. */
export function amountLeft(total: number, lines: readonly number[], currency: Digits): number {
  return splitOf(total, lines, currency).remaining;
}

/**
 * What is left shared among the empty lines (`empty[i]`), the odd units to the first ones; the other lines as they
 * are. With no empty line it changes nothing. One empty line takes it all, as the phone's one blank line does.
 */
export function distribute(
  total: number,
  lines: readonly number[],
  empty: readonly boolean[],
  currency: Digits,
): number[] {
  const d = currency.digits;
  const at = lines.flatMap((_, i) => (empty[i] ? [i] : []));
  if (!at.length) return [...lines];
  const left = unitsOf(total, d) - lines.reduce((sum, l, i) => sum + (empty[i] ? 0 : unitsOf(l, d)), 0);
  // Actual's onDistributeRemainder: the share rounded down, a unit more to the first lines until it adds up.
  const each = Math.floor(left / at.length);
  let odd = left - each * at.length;
  const share = new Map(at.map((i) => [i, each + (odd-- > 0 ? 1 : 0)]));
  return lines.map((l, i) => (share.has(i) ? fromUnits(share.get(i) ?? 0, d) : l));
}
