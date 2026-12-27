// Kuwait, Bahrain, Egypt, Jordan and Tunisia keep three decimals (CurrencyUtilities.as:24 rounds to the locale's
// decimalDigits). A third-decimal amount is neither whole nor zero, and two-decimal budgets read as before.
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { amountFormatter } from '../../src/ui/tabs/budget/amount';
import { progress } from '../../src/engine/budget/plan';
import { passesFilter } from '../../src/ui/tabs/budget/budget-view';

const kwd = currencyOf('ar_KW', null, 'ar_KW');
const inr = currencyOf('hi_IN', null, 'en_IN');

describe('a three-decimal currency', () => {
  it('never falls back to a rounded figure for an amount with a third decimal', () => {
    const amount = amountFormatter(
      (n) => kwd.format(n),
      (n) => kwd.format(n, 0),
      kwd,
    );
    expect(amount(1.004).whole).toBeNull();
    expect(amount(1).whole).not.toBeNull();
  });

  it('counts a third-decimal balance as overspent, available, budgeted or active', () => {
    expect(passesFilter('overspent', [0, 0, -0.004], kwd)).toBe(true);
    expect(passesFilter('available', [0, 0, 0.004], kwd)).toBe(true);
    expect(passesFilter('budgeted', [0.004, 0, 0], kwd)).toBe(true);
    expect(passesFilter('activity', [0, -0.004, 0], kwd)).toBe(true);
    expect(progress([0, 0, -0.004], kwd).overspent).toBe(true);
  });

  it('leaves two-decimal budgets as they were', () => {
    const amount = amountFormatter(
      (n) => inr.format(n),
      (n) => inr.format(n, 0),
      inr,
    );
    expect(amount(1.5).whole).toBeNull();
    expect(amount(12).whole).not.toBeNull();
    expect(passesFilter('overspent', [0, 0, -0.01], inr)).toBe(true);
    expect(passesFilter('available', [0, 0, 0], inr)).toBe(false);
    expect(progress([0, -10, 0], inr)).toMatchObject({ overspent: false, fraction: 1 });
  });
});
