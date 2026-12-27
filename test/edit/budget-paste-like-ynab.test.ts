// A figure pasted into the Assigned field as a statement or a screen shows it ("$1,234.56") is read as YNAB reads it
// (checked in YNAB 2026-11-29: "$1,234.56" assigned $1,234.56; audit P1-4). Digits from an Arabic, Persian or
// full-width keyboard are the same digits (audit P2-6, right-to-left). What isn't a sum is still refused.
import { expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { budgetChange } from '../../src/engine/edit/budget';

const usd = currencyOf('en_US', 'USD', 'en_US');
const eur = currencyOf('de_DE', 'EUR', 'de_DE');
const typed = (text: string, current = 0, currency = usd) =>
  budgetChange(text, current, '2026-11', 'c', currency, true);
const set = (budget: number) => ({ budget, month: '2026-11', categoryId: 'c' });

it('reads past a currency sign, as YNAB does', () => {
  expect(typed('$1,234.56')).toEqual(set(1234.56));
  expect(typed('−$40.00', 10)).toEqual(set(-40)); // copied from our own screen
  expect(typed('-$20')).toEqual(set(-20));
  expect(typed('+$5', 10)).toEqual(set(15));
  expect(typed('$10*2')).toEqual(set(20));
  expect(typed('€12', 0, eur)).toEqual(set(12));
  expect(typed(' $ 7.50 ')).toEqual(set(7.5));
});

it('reads Arabic-Indic, Persian and full-width digits as the same digits', () => {
  expect(typed('٣٤')).toEqual(set(34));
  expect(typed('٣٤٫٥')).toEqual(set(34.5));
  expect(typed('١٬٢٣٤٫٥٦')).toEqual(set(1234.56));
  expect(typed('۱۲')).toEqual(set(12));
  expect(typed('１２．５')).toEqual(set(12.5));
});

it('still refuses what is not a sum', () => {
  for (const t of ['$', 'abc', '$abc', '12abc', '1e5', '50%', '(20)', '--5', '$$', '*2'])
    expect(typed(t), t).toBe('invalid');
});
