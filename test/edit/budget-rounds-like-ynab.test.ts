// A sub-cent figure typed into Assigned comes to whole cents as each app does it (audit P2-1). New YNAB's field,
// measured 2026-11-29 on Kids Activities in the Test Budget (then set back to $0.00): 1.005 → $1.00, 1.015 → $1.01,
// 1.006 → $1.01, 2.675 → $2.67, Ready to Assign moving by exactly that, so only whole cents are kept. YNAB 4 budgets
// keep desktop's half-away-from-zero rounding (roundAmount, CurrencyUtilities.as), as YNAB 4 rounds them.
import { expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { budgetChange } from '../../src/engine/edit/budget';

const usd = currencyOf('en_US', 'USD', 'en_US');
const typed = (text: string, rules?: 'ynab4' | 'nynab', current = 0) =>
  budgetChange(text, current, '2026-11', 'c', usd, true, rules);
const set = (budget: number) => ({ budget, month: '2026-11', categoryId: 'c' });

it('on nYNAB’s rules, rounds a typed sub-cent figure as YNAB’s field does', () => {
  expect(typed('1.005', 'nynab')).toEqual(set(1));
  expect(typed('1.015', 'nynab')).toEqual(set(1.01));
  expect(typed('1.006', 'nynab')).toEqual(set(1.01));
  expect(typed('2.675', 'nynab')).toEqual(set(2.67));
  // The same either side of zero, and in a sum.
  expect(typed('-1.005', 'nynab')).toEqual(set(-1));
  expect(typed('2.01*0.5', 'nynab')).toEqual(set(1));
  // Added to what is there: the typed part is rounded, then added.
  expect(typed('+1.005', 'nynab', 5)).toEqual(set(6));
  expect(typed('0.004', 'nynab', 5)).toEqual(set(0));
});

it('on YNAB4’s rules, and by default, keeps rounding half away from zero as YNAB4 does', () => {
  for (const rules of ['ynab4', undefined] as const) {
    expect(typed('1.005', rules)).toEqual(set(1.01));
    expect(typed('2.675', rules)).toEqual(set(2.68));
    expect(typed('-1.005', rules)).toEqual(set(-1.01));
  }
});
