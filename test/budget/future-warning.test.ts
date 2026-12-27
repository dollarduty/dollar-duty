// The future-month warning only picks the first future month below zero from the engine's per-month figures; these are
// made-up months, never a real budget.
import { describe, expect, it } from 'vitest';
import { futureWarningWords, negativeFutureMonth } from '../../src/engine/budget/plan';
import { currencyOf } from '../../src/engine/core/currency';

const inr = currencyOf('hi_IN', null, 'en_IN');
const month = (m: string, availableToBudget: number, budgeted = 0) => ({ month: m, availableToBudget, budgeted });

describe('negativeFutureMonth', () => {
  it('finds no month when every future figure is zero or positive', () => {
    const months = [month('2026-12', 500), month('2027-01', 0, 500), month('2027-02', 100)];
    expect(negativeFutureMonth(months, '2026-12', inr)).toBeNull();
  });

  it('warns about nothing while this month is itself negative', () => {
    const months = [month('2026-11', -50), month('2026-12', -50), month('2027-01', -200, 150)];
    expect(negativeFutureMonth(months, '2026-12', inr)).toBeNull();
  });

  it('picks the first future month below zero from budgeting ahead, not a later one', () => {
    const months = [
      month('2026-12', 500),
      month('2027-01', 100, 400),
      month('2027-02', -380.5, 480.5),
      month('2027-03', -900, 520),
    ];
    expect(negativeFutureMonth(months, '2026-12', inr)).toEqual(month('2027-02', -380.5, 480.5));
  });

  it('is not stealing from the future when the drop is this month’s overspending carried on, with nothing budgeted ahead', () => {
    // +100 this month, 200 overspent in cash: next month starts 100 short, though nothing was budgeted in it.
    const months = [month('2026-12', 100), month('2027-01', -100)];
    expect(negativeFutureMonth(months, '2026-12', inr)).toBeNull();
  });

  it('uses the currency’s sign, so a figure that rounds to zero is not negative', () => {
    const months = [month('2026-12', 0), month('2027-01', -0.004, 10), month('2027-02', -0.01)];
    expect(negativeFutureMonth(months, '2026-12', inr)).toEqual(month('2027-02', -0.01));
  });

  it('finds nothing without this month’s figures', () => {
    expect(negativeFutureMonth([month('2027-01', -80, 80)], '2026-12', inr)).toBeNull();
  });
});

describe('futureWarningWords', () => {
  it('uses YNAB4’s words on YNAB4’s rules and nYNAB’s on its rules', () => {
    expect(futureWarningWords('ynab4', 'February 2027')).toBe('Overbudgeted in February 2027');
    expect(futureWarningWords('nynab', 'February 2027')).toBe('Ready to Assign in February 2027');
    expect(futureWarningWords(undefined, 'February 2027')).toBe('Overbudgeted in February 2027');
  });
});
