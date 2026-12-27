// What a typed amount means, for every field in both views: "1,200.50", "40+5", "12*3" (a keyboard's * and / are the
// calculator's × and ÷), "−5" copied from the screen. Rounded to the currency as desktop rounds. Nothing else in the
// views reads a typed amount (test/edit/guard.test.ts).
import type { Currency } from '../budget/model';
import type { SumRounding } from '../core/currency';

type Parse = Pick<Currency, 'parse'>;

/** A typed sum of any sign; '' is 0. Null when it isn't a sum. */
export function typedSum(text: string, currency: Parse, rounding?: SumRounding): number | null {
  return currency.parse(text, rounding);
}

/** A typed amount that can't be negative: a transaction's, a split line's, money moved. Null when it isn't one. */
export function typedAmount(text: string, currency: Parse): number | null {
  const n = typedSum(text, currency);
  return n === null || n < 0 ? null : n;
}

/**
 * `currency` for text the app's own number pad made (applyTillKey), or an agent wrote: a "." is always the decimal,
 * whatever the budget's number format, where a text field's is read as the format writes it.
 */
export const onPad = <C extends Pick<Currency, 'parse' | 'parsePad'>>(currency: C): C => ({
  ...currency,
  parse: currency.parsePad,
});

/** Text the number pad made, as the budget's number format writes it: "12.50+3" is "12,50+3" with a decimal comma. */
export const padText = (text: string, currency: Pick<Currency, 'decimal'>): string =>
  text.replaceAll('.', currency.decimal);

/** An amount as a text field starts with it, to be typed over: no grouping and no symbol, in the budget's decimals. */
export function amountText(amount: number, currency: Pick<Currency, 'digits' | 'decimal'>): string {
  // With "-" or "/" for decimals only a whole set of places reads as one ("100-20", never "100-2").
  const text =
    Number.isInteger(amount) || currency.decimal === '.' || currency.decimal === ','
      ? String(amount)
      : amount.toFixed(currency.digits);
  return text.replace('.', currency.decimal);
}

/** An amount in whole minor units (cents, fils, yen), exact up to 2^53 of them. */
export function unitsOf(amount: number, digits: number): number {
  return Math.sign(amount) * Math.round(Math.abs(amount) * 10 ** digits + 1e-7);
}

/** Whole minor units back to an amount. */
export function fromUnits(units: number, digits: number): number {
  return units === 0 ? 0 : units / 10 ** digits;
}
