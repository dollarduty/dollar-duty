// New YNAB's Auto-Assign against YNAB's own panel for the same plan (test/fixtures/nynab/example-plan.json, imported as
// the screens import it), November 2026. The figures YNAB showed for its month totals and per category, read off its
// inspector side by side, are the expected values here; where the export is older than the live plan the check says so.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { type AutoAssign, autoAssignInputs, autoAssignOption, autoAssignOptions } from '../../src/engine/budget/plan';
import type { BudgetView } from '../../src/engine/budget/session';
import { autoAssignChange, autoAssignFills } from '../../src/engine/edit';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const MONTH = '2026-11';

let budget: ReturnType<typeof createBudget>;
beforeAll(async () => {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  budget = createBudget(origin.tab(io));
  const plan = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
  const path = await budget.importBudget(
    importSource({ name: 'Example', budget: plan, formats: FORMATS, rules: 'nynab' }),
  );
  await budget.open(path);
});

const view = () => budget.view() as BudgetView;
const option = (kind: AutoAssign) => autoAssignOption(kind, autoAssignInputs(view(), MONTH));
const idOf = (name: string) => {
  const c = view().categories.find((x) => x.name === name || x.name.endsWith(` ${name}`));
  if (!c) throw new Error(`no category ${name}`);
  return c.id;
};
const cell = (name: string, month = MONTH) => view().months.find((m) => m.month === month)?.categories[idOf(name)];

describe('Auto-Assign’s month totals, as YNAB shows them for November', () => {
  it('is on nYNAB’s rules', () => expect(view().rules).toBe('nynab'));
  it('Assigned Last Month: $2,524.21, what October assigned', () =>
    expect(option('assigned-last-month').figure).toBe(2524.21));
  it('Spent Last Month: $3,719.56, October’s spending, card payments aside', () =>
    expect(option('spent-last-month').figure).toBe(3719.56));
  it('Average Assigned: $2,790.55, each category over the months since it first had any', () =>
    expect(option('average-assigned').figure).toBe(2790.55));
  it('Average Spent: $3,117.05', () => expect(option('average-spent').figure).toBe(3117.05));
  it('Underfunded: $1,264.51, a card’s payment counting only what covering the month’s card overspending leaves', () =>
    expect(option('underfunded').figure).toBe(1264.51));
  it('Reduce Overfunding: $214.25', () => expect(option('reduce-overfunding').figure).toBe(214.25));
  it('Reset Available Amount and Reset Assigned Amount show $0.00, as YNAB’s do', () => {
    expect(option('reset-available').figure).toBe(0);
    expect(option('reset-assigned').figure).toBe(0);
  });
  it('lists every option in YNAB’s order', () => {
    expect(autoAssignOptions(autoAssignInputs(view(), MONTH)).map((o) => o.label)).toEqual([
      'Underfunded',
      'Assigned Last Month',
      'Spent Last Month',
      'Average Assigned',
      'Average Spent',
      'Reduce Overfunding',
      'Reset Available Amount',
      'Reset Assigned Amount',
    ]);
  });
});

describe('Auto-Assign for one category, as YNAB’s inspector shows it', () => {
  const fills = (name: string) =>
    Object.fromEntries(autoAssignFills(view(), MONTH, idOf(name)).map((f) => [f.kind, f.amount]));
  it('Groceries: last month $102.33 assigned and spent, averages $51.17 and $177.06', () => {
    expect(fills('Groceries')).toMatchObject({
      'assigned-last-month': 102.33,
      'spent-last-month': 102.33,
      'average-assigned': 51.17,
      'average-spent': 177.06,
    });
  });
  it('Car Maintenance: $340.00 last month, averages $170.00 and $177.50', () => {
    expect(fills('Car Maintenance')).toMatchObject({
      'assigned-last-month': 340,
      'spent-last-month': 340,
      'average-assigned': 170,
      'average-spent': 177.5,
    });
  });
  it('Reduce Overfunding takes what a target’s month was given beyond what it asks: G4 $50, G9 $25, G1 $60, Coffee $4.75', () => {
    for (const [name, off] of [
      ['G4 Monthly refill', 50],
      ['G9 Yearly refill', 25],
      ['G1 Yearly insurance', 60],
      ['Coffee', 4.75],
    ] as const) {
      expect(fills(name)['reduce-overfunding'], name).toBeCloseTo((cell(name)?.[0] ?? 0) - off, 2);
    }
  });
  it('Reset Available Amount brings Available to zero; Reset Assigned Amount assigns nothing', () => {
    const c = cell('G4 Monthly refill');
    expect(fills('G4 Monthly refill')['reset-available']).toBeCloseTo((c?.[0] ?? 0) - (c?.[2] ?? 0), 2);
    expect(fills('G4 Monthly refill')['reset-assigned']).toBe(0);
  });
  it('leaves out what would change nothing: Childcare’s target is met exactly, so nothing to reduce', () => {
    expect(Object.keys(fills('Childcare'))).not.toContain('reduce-overfunding');
  });
});

describe('a card’s payment category', () => {
  const card = (name: string) => view().categories.find((c) => c.name === name)?.id ?? '';
  const owes = (name: string) => Math.max(0, -(view().accounts.find((a) => a.name === name)?.balance ?? 0));
  const available = (name: string) => view().months.find((m) => m.month === MONTH)?.categories[card(name)]?.[2] ?? 0;
  const cellFill = (name: string) =>
    autoAssignFills(view(), MONTH, card(name)).find((f) => f.kind === 'underfunded')?.amount;
  it('Underfunded alone is what the card owes beyond what the category holds, as YNAB’s inspector shows it', () => {
    // DD E6 $50: $30 owed, −$20 held. DD E1 $100: $70 owed, −$30 held. Test Card $630: $60 owed, −$570 held.
    expect([owes('DD E6 card'), available('DD E6 card'), cellFill('DD E6 card')]).toEqual([30, -20, 50]);
    expect([owes('DD E1 card'), available('DD E1 card'), cellFill('DD E1 card')]).toEqual([70, -30, 100]);
    expect(cellFill('Test Card')).toBe(630);
  });
  it('for the month, less what covering T-E1-X’s card overspending brings DD E1 ($30), and a card with a target only its target and overspending ($570)', () => {
    const o = option('underfunded');
    expect(o.assign[card('DD E6 card')]).toBe(50);
    expect(o.assign[card('DD E1 card')]).toBe(30);
    expect(o.assign[card('Test Card')]).toBe(570);
  });
  it('Reduce Overfunding is what it holds beyond what the card owes (YNAB: Visa $24.50, DD E3 $50)', () => {
    const o = option('reduce-overfunding');
    expect(o.assign[card('Visa Credit Card')]).toBe(399.5 - 24.5);
    expect(o.assign[card('DD E3 card')]).toBe(100 - 50);
  });
  it('gets no amounts from the month’s spending, which YNAB’s totals leave card payments out of; what it was assigned counts (dd-eval-audit.test.ts)', () => {
    for (const kind of ['spent-last-month', 'average-spent'] as const)
      expect(card('Visa Credit Card') in option(kind).assign).toBe(false);
    for (const kind of ['assigned-last-month', 'average-assigned'] as const)
      expect(option(kind).assign[card('Visa Credit Card')]).toBe(0);
  });
});

describe('picking an option', () => {
  it('gives each category its amount, and nothing is left to reduce', async () => {
    const o = option('reduce-overfunding');
    const change = autoAssignChange(o, MONTH);
    expect(change).not.toBeNull();
    await budget.opened().change(change!);
    const after = view().months.find((m) => m.month === MONTH)?.categories ?? {};
    for (const [id, amount] of Object.entries(o.assign)) expect(after[id]?.[0]).toBeCloseTo(amount, 2);
    expect(option('reduce-overfunding').assign).toEqual({});
  });
});
