// New YNAB's targets come across on import and show on the budget as new YNAB shows them: every category month's
// Underfunded, funded, left and percent, worked out from the imported budget's own figures, against YNAB's API figures
// for its example plan (test/fixtures/nynab/example-plan.json). They are kept beside the budget (sync/entries-file.ts),
// so the budget's entities are the same with or without them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-11-21';
const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

const idOf = (made: ReturnType<typeof nynabToBudget>, name: string) => {
  const e = [...made.entities.values()].find((x) => x.entityType === 'category' && !x.isTombstone && x.name === name);
  if (!e) throw new Error(`no category ${name}`);
  return e.entityId;
};

type Goal = Record<
  'goal_under_funded' | 'goal_overall_funded' | 'goal_overall_left' | 'goal_percentage_complete',
  number | null
>;

describe('nYNAB’s targets on import', () => {
  for (const rules of ['nynab', 'ynab4'] as const) {
    const made = nynabToBudget(source, FORMATS, TODAY, rules);

    it(`come across for every category that has one (${rules} rules), and only a card payment’s is left behind, on YNAB4’s`, () => {
      const cards = source.category_groups?.find((g) => g.name === 'Credit Card Payments')?.id;
      const named = source.categories?.filter((c) => c.goal_type && !c.deleted) ?? [];
      expect(named.some((c) => c.category_group_id === cards)).toBe(true);
      // A card payment category is a category only on new YNAB's rules; on YNAB 4's its target is left behind (nynab-card-targets.test.ts).
      const kept = rules === 'nynab' ? named : named.filter((c) => c.category_group_id !== cards);
      expect(Object.keys(made.targets).sort()).toEqual(kept.map((c) => idOf(made, c.name)).sort());
      expect(made.report.dropped.filter((d) => /^Targets/.test(d))).toHaveLength(rules === 'nynab' ? 0 : 1);
    });
  }

  it('show what YNAB shows, month by month, on nYNAB’s rules', () => {
    const made = nynabToBudget(source, FORMATS, TODAY, 'nynab');
    // YNAB's API gives a later month as if it had begun, unlike its screen, which counts nothing left over towards a refill
    // until then (test/budget/targets-later-months.test.ts): so each month is read as the one we are in.
    const viewIn = (month: string) => readBudget(made.entities, undefined, {}, month, 'nynab', made.targets);
    let checked = 0;
    for (const m of source.months ?? []) {
      const month = m.month.slice(0, 7);
      const shownMonth = viewIn(month).months.find((x) => x.month === month);
      for (const k of m.categories) {
        const ynab = k as unknown as Goal;
        if (!k.goal_type || ynab.goal_under_funded === null || k.deleted) continue;
        const shown = shownMonth?.targets?.[idOf(made, k.name)];
        expect({
          name: k.name,
          month: m.month,
          ...(shown && {
            underfunded: shown.underfunded,
            funded: shown.funded,
            left: shown.left,
            percent: shown.percent,
          }),
        }).toEqual({
          name: k.name,
          month: m.month,
          underfunded: (ynab.goal_under_funded ?? 0) / 1000,
          funded: (ynab.goal_overall_funded ?? 0) / 1000,
          left: (ynab.goal_overall_left ?? 0) / 1000,
          percent: ynab.goal_percentage_complete,
        });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('are kept beside the budget: its entities are the same with or without them', () => {
    const made = nynabToBudget(source, FORMATS, TODAY, 'nynab');
    expect(
      [...made.entities.values()].some((e) => Object.keys(e).some((k) => /goal|cadence|wholeAmount|snooze/i.test(k))),
    ).toBe(false);
  });
});
