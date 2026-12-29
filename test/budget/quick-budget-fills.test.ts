// A month's Quick Budget as both views offer it: the questions name the months and the categories they touch, and what a
// fill says it adds is what it adds.
import { describe, expect, it } from 'vitest';
import type { Month } from '../../src/engine/budget/model';
import { fillAdds, quickBudgetFills } from '../../src/engine/budget/plan';
import { currencyOf } from '../../src/engine/core/currency';

const usd = currencyOf('en_US', 'USD', 'en_US');
const month = (m: string, categories: Month['categories']) =>
  ({ month: m, categories, hasData: true, scheduled: {} }) as unknown as Month;
const months = [
  month('2026-10', { FOOD: [80, -50.1, 29.9], RENT: [900, -900, 0], FUN: [20.2, 0, 20.2] }),
  month('2026-11', { FOOD: [0, 0, 29.9], RENT: [900, 0, 900], FUN: [0, 0, 20.2] }),
];
const fills = (among?: number) => quickBudgetFills(months, '2026-11', '2026-11-05', usd, (m) => `<${m}>`, among);
const question = (kind: string, among?: number) => fills(among).find((f) => f.kind === kind)?.question;

describe('a month’s Quick Budget fills', () => {
  it('names the month an amount comes from and the month it goes to', () => {
    expect(question('budgeted-last-month')).toContain('<2026-10>');
    expect(question('scheduled')).toContain('<2026-11>');
  });

  it('asks about the picked categories alone', () => {
    expect(question('zero', 2)).toBe(
      `Budget ${usd.plain(0)} for the 2 categories picked? This replaces their budgeted amounts in <2026-11>.`,
    );
    expect(question('outflows-last-month', 1)).toContain('the empty budget cells of the category picked');
  });

  it('counts only the empty cells, and takes away what zero clears', () => {
    const adds = (kind: Parameters<typeof fillAdds>[1]) =>
      fillAdds(months, kind, '2026-11', ['FOOD', 'RENT', 'FUN'], '2026-11-05', 2);
    expect(adds('budgeted-last-month')).toEqual({ categories: 2, adds: 100.2 });
    expect(adds('zero')).toEqual({ categories: 1, adds: -900 });
  });
});
