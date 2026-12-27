// Quick Budget for one category: desktop's budgeted cell menu on both views. The phone's number pad offers the same amounts in the same words; a tap puts one in
// the pad and Done budgets it, making the very change desktop's menu makes.
import { describe, expect, it } from 'vitest';
import type { Month } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { budgetChange, budgetTo, cellFills } from '../../src/engine/edit';

const month = (m: string, categories: Month['categories'] = {}, hasData = true): Month => ({
  month: m,
  notBudgetedLastMonth: 0,
  overspentLastMonth: 0,
  income: 0,
  budgeted: 0,
  outflows: 0,
  remaining: 0,
  availableToBudget: 0,
  categories,
  note: '',
  notes: {},
  waiting: [],
  hasData,
  scheduled: {},
  upcoming: {},
});

/** What the phone's pad holds after a tap on a fill (BudgetKeypad's `set`). */
const padText = (amount: number, digits: number) => String(Math.round(amount * 10 ** digits) / 10 ** digits);

describe('quick budget for one category', () => {
  const months = [
    month('2026-08', { c: [90, -60, 30] }),
    month('2026-09', { c: [100, -80, 50] }),
    month('2026-10', { c: [120.5, -100.25, 70.25] }),
    { ...month('2026-11', { c: [50, -20, 100.25] }, false), scheduled: { c: 45 } },
  ];

  it('offers desktop’s amounts in its order, scheduled outflows included, then zero', () => {
    const usd = currencyOf('en_US', 'USD', 'en_US');
    expect(cellFills(months, '2026-11', 'c', '2026-11-05', usd).map((f) => [f.label, f.amount])).toEqual([
      ['Budgeted last month', 120.5],
      ['Outflows last month', 100.25],
      ['Average outflows, last 3 months', 80.08],
      ['Scheduled outflows this month', 45],
      ['Balance to 0.00', -50.25],
      ['Set budget to zero', 0],
    ]);
  });

  it('a fill put in the phone’s pad budgets exactly what desktop’s menu budgets, in any currency format', () => {
    for (const currency of [
      currencyOf('en_US', 'USD', 'en_US'),
      currencyOf('de_DE', 'EUR', 'de_DE'),
      currencyOf('fr_FR', 'EUR', 'fr_FR'),
      currencyOf('ar_KW', 'KWD', 'en_US'),
      currencyOf('ja_JP', 'JPY', 'ja_JP'),
    ]) {
      const shown = months.map((m) => ({
        ...m,
        categories: {
          c: m.categories.c.map((n) =>
            typeof n === 'number' ? Math.round(n * 10 ** currency.digits) / 10 ** currency.digits : n,
          ) as Month['categories'][string],
        },
      }));
      const now = shown[3].categories.c[0];
      for (const f of cellFills(shown, '2026-11', 'c', '2026-11-05', currency)) {
        const phone = budgetChange(padText(f.amount, currency.digits), now, '2026-11', 'c', currency);
        expect([currency.locale, f.kind, phone]).toEqual([
          currency.locale,
          f.kind,
          budgetTo(f.amount, now, '2026-11', 'c', currency),
        ]);
      }
    }
  });

  it('leaves out what the category already holds, and offers nothing with no history and nothing budgeted', () => {
    const usd = currencyOf('en_US', 'USD', 'en_US');
    const held = [...months.slice(0, 3), month('2026-11', { c: [120.5, -20, 170.75] }, false)];
    expect(cellFills(held, '2026-11', 'c', '2026-11-05', usd).map((f) => f.kind)).not.toContain('budgeted-last-month');
    expect(cellFills([month('2026-11', {}, false)], '2026-11', 'c', '2026-11-05', usd)).toEqual([]);
  });
});
