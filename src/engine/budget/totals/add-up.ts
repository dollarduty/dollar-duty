// Money added up: rounded to the currency's decimals once, at the end, so a total never shows a floating-point remainder.
import { roundAmount } from '../../core/currency';

/** What the amounts add up to; 0, never a negative zero, for none. */
export function addUp(amounts: Iterable<number>, digits: number): number {
  let total = 0;
  for (const amount of amounts) total += amount;
  return roundAmount(total, digits);
}
