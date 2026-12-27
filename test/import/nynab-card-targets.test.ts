// The target on a credit card's payment category: it comes across only on new YNAB's rules, where the card has such a
// category (its Pre-YNAB Debt one, marked). A target of the budgeter's own on a Pre-YNAB Debt category carries no mark and
// always shows.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { freshStart } from '../../src/engine/budget/session/fresh-start';
import { liveTargets } from '../../src/engine/budget/plan/targets';
import { currencyOf } from '../../src/engine/core/currency';
import { parseTarget } from '../../src/engine/core/targets';
import { formOf, targetOf } from '../../src/engine/edit/target-form';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-11-21';
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const cardTarget = (targets: ReturnType<typeof nynabToBudget>['targets']) => {
  const marked = Object.entries(targets).filter(([, t]) => t.cardPayment);
  expect(marked).toHaveLength(1);
  return marked[0];
};
const entries = (targets: object) =>
  Object.fromEntries(
    Object.entries(targets).map(([id, value]) => [id, { value, at: '2026-11-21T00:00:00.000Z' }]),
  ) as unknown as Parameters<typeof liveTargets>[0];

describe('a credit card payment target imported from nYNAB', () => {
  it('comes across on nYNAB’s rules, and is left out on YNAB4’s, which the report says', () => {
    const [id] = cardTarget(nynabToBudget(plan(), FORMATS, TODAY, 'nynab').targets);
    expect(id).toMatch(/^Category\/PreYNABDebt/);
    const made = nynabToBudget(plan(), FORMATS, TODAY, 'ynab4');
    expect(Object.values(made.targets).some((t) => t.cardPayment)).toBe(false);
    expect(Object.keys(made.targets).length).toBeGreaterThan(0);
    expect(made.report.dropped).toContain('Targets of 1 credit card payment category: they need nYNAB’s numbers.');
  });

  it('shows on nYNAB’s rules, and stays out of effect where an earlier version kept it on YNAB4’s', async () => {
    const store = new MemoryIO();
    const origin = new Origin(store);
    origin.now = new Date(2026, 10, 21, 12).getTime();
    const budget = createBudget(
      origin.tab(
        new ValidatingIO(store, {
          shapes: null,
          unverified: 'collect',
          may: { create: true, rules: true, targets: true, loans: true },
        }),
      ),
    );
    await budget.open(
      await budget.importBudget(importSource({ name: 'Example', budget: plan(), formats: FORMATS, rules: 'nynab' })),
    );
    const [id, t] = cardTarget(nynabToBudget(plan(), FORMATS, TODAY, 'nynab').targets);
    expect(budget.view().months.find((m) => m.month === '2026-11')?.targets?.[id]).toBeDefined();
    expect(liveTargets(entries({ [id]: t }), 'ynab4')).toEqual({});
  });

  it('leaves a target set by hand on a Pre-YNAB Debt category showing', () => {
    const [id, { cardPayment: _, ...own }] = cardTarget(nynabToBudget(plan(), FORMATS, TODAY, 'nynab').targets);
    expect(Object.keys(liveTargets(entries({ [id]: own }), 'ynab4'))).toEqual([id]);
  });

  it('keeps its mark when saved, read back and edited', () => {
    const currency = currencyOf('en_US', 'USD', 'en_US');
    const [, t] = cardTarget(nynabToBudget(plan(), FORMATS, TODAY, 'nynab').targets);
    const read = parseTarget(JSON.parse(JSON.stringify(t)));
    expect(read).toEqual(t);
    expect(targetOf(formOf(t, currency), t, TODAY, currency)).toMatchObject({ cardPayment: true });
  });

  it('goes along with a fresh start on nYNAB’s rules', () => {
    const made = nynabToBudget(plan(), FORMATS, TODAY, 'nynab');
    const [, t] = cardTarget(made.targets);
    const fresh = freshStart(made.entities.values(), {
      name: 'Fresh',
      today: TODAY,
      rules: 'nynab',
      targets: made.targets,
    });
    const again = nynabToBudget(fresh.budget, fresh.formats, TODAY, 'nynab');
    expect(again.report.ok).toBe(true);
    expect(cardTarget(again.targets)[1]).toMatchObject({ type: t.type, amount: t.amount });
    expect(fresh.left.join(' ')).not.toMatch(/target/);
  });
});
