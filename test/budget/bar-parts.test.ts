// A category row's bar (engine barParts) against new YNAB's own bar for its example plan (test/fixtures/nynab/example-plan.json):
// each part's share of the bar as YNAB's Plan page drew it on app.ynab.com on 2026-11-28, read off its
// ynab-new-budget-bar-v2 segments (striped spending, solid money left, red overspending) and their week sections.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { barParts } from '../../src/engine/budget/plan';
import { readBudget } from '../../src/engine/budget/view/view';
import { parseTarget, type Target } from '../../src/engine/core/targets';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');
const targets: Record<string, Target> = {};
for (const [id, v] of Object.entries(made.targets)) {
  const t = parseTarget(v);
  if (t) targets[id] = t;
}
const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab', targets);
const november = view.months.find((m) => m.month === '2026-11');

function barOf(name: string) {
  const c = view.groups.flatMap((g) => g.categories).find((x) => x.name === name);
  if (!c || !november) throw new Error(`no category ${name}`);
  return barParts(november.categories[c.id], november.targets?.[c.id], view.currency);
}

/** [spent, available, over] as a share of the bar, to a tenth of a percent, and the tone. */
function shares(name: string) {
  const b = barOf(name);
  const pc = (n: number) => (b.whole > 0 ? Math.round((n / b.whole) * 1000) / 10 : 0);
  return [pc(b.spent), pc(b.available), pc(b.over), b.tone];
}

describe('a category row’s bar', () => {
  it('cuts the bar where YNAB’s Plan page does, row by row', () => {
    const ynab: [string, (number | string)[]][] = [
      ['Pet Care', [100, 0, 0, 'funded']],
      ['Kids Activities', [0, 0, 0, 'funded']],
      ['G11 DD Loan', [75, 0, 0, 'short']],
      ['G10 Weekly set aside', [0, 0, 0, 'short']],
      ['G9 Yearly refill', [0, 16.7, 0, 'funded']],
      ['G5 Monthly set aside', [26.7, 73.3, 0, 'funded']],
      ['G4 Monthly refill', [48, 52, 0, 'funded']],
      ['G3 Weekly refill', [10, 20, 0, 'short']],
      ['G1 Yearly insurance', [0, 25, 0, 'funded']],
      ['T24-receiver', [25, 75, 0, 'funded']],
      ['T-E1-X', [0, 0, 100, 'over']],
      ['T20-two-cards', [66.7, 0, 33.3, 'over']],
      ['Subscriptions', [34.4, 0, 0, 'short']],
      ['Insurance', [12.5, 37.5, 0, 'funded']],
      ['Home Repairs', [0, 0, 0, 'funded']],
      ['Car Maintenance', [0, 100, 0, 'funded']],
      ['Christmas', [0, 50, 0, 'funded']],
      ['Coffee', [19.2, 80.8, 0, 'funded']],
      ['🍽️ Dining out', [63, 23.7, 0, 'short']],
    ];
    expect(ynab.map(([name]) => [name, shares(name)])).toEqual(ynab);
  });

  it('marks a weekly target’s weeks where YNAB’s sections meet', () => {
    // G3: four weeks of $25.00 in a $100.00 bar (YNAB: four sections of 25%); Coffee: $10.00 weeks in $24.75 (40.4%, 40.4%, 19.2%).
    const g3 = barOf('G3 Weekly refill');
    expect((g3.week ?? 0) / g3.whole).toBe(0.25);
    const coffee = barOf('Coffee');
    expect(Math.round(((coffee.week ?? 0) / coffee.whole) * 1000) / 10).toBe(40.4);
  });

  it('gives what a target still needs this month a stretch of its own, apart from what later months need', () => {
    // YNAB draws both as bare track; this bar tells "fill this now" from "this comes later".
    const g8 = barOf('G8 Every 3 months');
    expect(g8.needed).toBeGreaterThan(0);
    expect(g8.tone).toBe('short');
    const g11 = barOf('G11 DD Loan');
    expect([g11.needed, g11.later]).toEqual([g11.whole - g11.spent, 0]);
  });

  it('shows spending on a balance with no date, which YNAB’s bar leaves empty', () => {
    const gifts = barOf('Gifts');
    expect(gifts.spent).toBeGreaterThan(0);
    expect(gifts.later).toBeGreaterThan(0);
  });

  it('draws a snoozed target’s month as if it had none', () => {
    expect(barOf('G7 Snoozed')).toMatchObject({ needed: 0, later: 0, tone: 'funded' });
  });
});
