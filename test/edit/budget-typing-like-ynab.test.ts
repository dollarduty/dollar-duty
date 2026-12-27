// What desktop's Assigned field makes of typing, held to new YNAB's (checked in YNAB 2026-11-29): a leading "+" adds to
// what is there, a leading minus sets a negative figure, and an amount too large to hold exactly is refused rather than
// stored as a different number. The phone's pad (no `adding`) keeps setting exactly what it sends.
import { describe, expect, it } from 'vitest';
import { AMOUNT_LIMIT, currencyOf } from '../../src/engine/core/currency';
import { budgetChange } from '../../src/engine/edit/budget';

const usd = currencyOf('en_US', 'USD', 'en_US');
const jpy = currencyOf('ja_JP', 'JPY', 'ja_JP');
const typed = (text: string, current: number, currency = usd) =>
  budgetChange(text, current, '2026-11', 'c', currency, true);
const set = (budget: number) => ({ budget, month: '2026-11', categoryId: 'c' });

describe('a leading "+" in the Assigned field', () => {
  it('adds to what is assigned, as YNAB does: 40 then "+10" is 50', () => {
    expect(typed('+10', 40)).toEqual(set(50));
    expect(typed(' +0.05 ', 40)).toEqual(set(40.05));
    expect(typed('+10*2', 40)).toEqual(set(60));
    expect(typed('+1,234.50', 0)).toEqual(set(1234.5));
    expect(typed('+500', 1000, jpy)).toEqual(set(1500));
  });

  it('can take away by adding a negative, and changes nothing when it adds 0', () => {
    expect(typed('+-15', 40)).toEqual(set(25));
    expect(typed('+0', 40)).toBeNull();
  });

  it('alone, or before something that is not a sum, is refused', () => {
    expect(typed('+', 40)).toBe('invalid');
    expect(typed('+abc', 40)).toBe('invalid');
  });
});

describe('a leading minus', () => {
  it('sets a negative figure, as YNAB does: 40 then "-5" is −5', () => {
    expect(typed('-5', 40)).toEqual(set(-5));
    expect(typed('−5', 40)).toEqual(set(-5));
  });
});

describe('without `adding` (the phone’s pad)', () => {
  it('sets exactly what it sends', () => {
    expect(budgetChange('+10', 40, '2026-11', 'c', usd)).toEqual(set(10));
    expect(budgetChange('-50.25', 40, '2026-11', 'c', usd)).toEqual(set(-50.25));
  });
});

describe('an amount too large to hold exactly', () => {
  it('is refused when typed, either way, in any currency', () => {
    expect(typed('12345678901234567.89', 0)).toBe('invalid');
    expect(typed('99999999999999999999', 0)).toBe('invalid');
    expect(typed('-1000000000000', 0)).toBe('invalid');
    expect(typed('1000000000000', 0, jpy)).toBe('invalid');
    expect(usd.parse(String(AMOUNT_LIMIT))).toBeNull();
  });

  it('is refused when a sum comes to it, or passes through a figure past it', () => {
    expect(typed('999999999999*10', 0)).toBe('invalid');
    expect(typed('99999999999999999999-99999999999999999999', 0)).toBe('invalid');
    expect(typed('+1', AMOUNT_LIMIT - 0.5)).toBe('invalid');
  });

  it('leaves everything YNAB takes, to the cent', () => {
    expect(typed('999999999.99', 0)).toEqual(set(999999999.99));
    expect(typed('999999999999.99', 0)).toEqual(set(999999999999.99));
    expect(typed('-999999999999.99', 0)).toEqual(set(-999999999999.99));
  });
});
