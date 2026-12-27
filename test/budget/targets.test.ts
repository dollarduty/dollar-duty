// A target's progress, month by month, as new YNAB works it out. The oracle is YNAB's own API reply for its example plan
// (test/fixtures/nynab/example-plan.json): each category month's goal_under_funded, goal_overall_funded,
// goal_overall_left and goal_percentage_complete, against that month's budgeted, activity and balance as YNAB gives them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type MonthFigures, targetProgress } from '../../src/engine/core/targets';
import { nynabTarget } from '../../src/engine/import/nynab-targets';
import type { NynabCategory, NynabMonth } from '../../src/engine/core/nynab-types';

const plan = JSON.parse(readFileSync(new URL('../fixtures/nynab/example-plan.json', import.meta.url), 'utf8')).data
  .plan as {
  categories: NynabCategory[];
  months: NynabMonth[];
  currency_format: { decimal_digits: number };
};
const SCALE = 10 ** plan.currency_format.decimal_digits;
/** YNAB's milliunits in the currency's own units, as the budget's figures are. */
const units = (m: number) => Math.round((m * SCALE) / 1000);

const figuresOf = (id: string) => {
  const by = new Map<string, MonthFigures>();
  for (const m of plan.months) {
    const c = m.categories.find((x) => x.id === id);
    if (c)
      by.set(m.month.slice(0, 7), {
        budgeted: units(c.budgeted),
        activity: units((c as unknown as { activity: number }).activity),
        available: units(c.balance),
      });
  }
  return (month: string) => by.get(month);
};

type Goal = NynabCategory &
  Record<'goal_under_funded' | 'goal_overall_funded' | 'goal_overall_left' | 'goal_percentage_complete', number | null>;

const cases = plan.categories
  .filter((c) => c.goal_type && !c.deleted)
  .flatMap((c) =>
    plan.months.flatMap((m) => {
      const k = m.categories.find((x) => x.id === c.id) as Goal | undefined;
      return k && k.goal_under_funded !== null
        ? [{ name: c.name, month: m.month.slice(0, 7), category: c, ynab: k }]
        : [];
    }),
  );

describe('a target’s progress, as nYNAB works it out', () => {
  it('has YNAB’s example plan to check against', () => {
    expect(cases.length).toBeGreaterThan(20);
  });

  for (const { name, month, category, ynab } of cases)
    it(`${name}, ${month}`, () => {
      const target = nynabTarget(category);
      expect(target).not.toBeNull();
      const got = targetProgress(target!, month, figuresOf(category.id), SCALE);
      expect(got && { underfunded: got.underfunded, funded: got.funded, left: got.left, percent: got.percent }).toEqual(
        {
          underfunded: units(ynab.goal_under_funded ?? 0),
          funded: units(ynab.goal_overall_funded ?? 0),
          left: units(ynab.goal_overall_left ?? 0),
          percent: ynab.goal_percentage_complete,
        },
      );
    });

  it('has nothing to say before the month it was made in', () => {
    const c = plan.categories.find((x) => x.name === 'Subscriptions')!;
    expect(targetProgress(nynabTarget(c)!, '2026-10', figuresOf(c.id), SCALE)).toBeNull();
  });

  it('is snoozed only in the month YNAB snoozed it, keeping YNAB’s figure, and the next month asks again (G7)', () => {
    const c = plan.categories.find((x) => x.name === 'G7 Snoozed')!;
    const t = nynabTarget(c)!;
    expect(t.snoozed).toBe('2026-11');
    const november = targetProgress(t, '2026-11', figuresOf(c.id), SCALE);
    expect(november).toMatchObject({ state: 'snoozed', underfunded: units(80000) });
    expect(targetProgress(t, '2026-12', figuresOf(c.id), SCALE)?.state).toBe('underfunded');
  });
});
