// Targets through the budgets the screens use: an import from new YNAB keeps them, a device sets, snoozes and removes
// them writing only its own targets file beside the budget, every other device takes them in at its next sync, and every
// file written passes the protocol validator, which lets a device write no targets file but its own.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import type { Target } from '../../src/engine/core/targets';
import type { Change } from '../../src/engine/budget/changes';
import type { Month } from '../../src/engine/budget/model';
import { budgetChange, categoryFills, cellFills, underfundedChange } from '../../src/engine/edit';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

function phone(store: MemoryIO) {
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  return { io, origin, budget: createBudget(origin.tab(io)) };
}

const targetFiles = (store: MemoryIO, path: string) =>
  [...store.files.keys()].filter((k) => k.startsWith(`${path}/dollar-duty.targets.`));
const idOf = (b: ReturnType<typeof createBudget>, name: string) => {
  const c = [...b.view().categories, ...b.view().hiddenCategories].find((x) => x.name === name);
  if (!c) throw new Error(`no category ${name}`);
  return c.id;
};
const november = (b: ReturnType<typeof createBudget>) => b.view().months.find((m) => m.month === '2026-11');
const monthly = (amount: number): Target => ({
  type: 'NEED',
  amount,
  cadence: 1,
  cadenceFrequency: 1,
  day: null,
  wholeAmount: true,
  targetMonth: null,
  created: '2026-11-01',
  snoozed: null,
});

async function imported() {
  const store = new MemoryIO();
  const first = phone(store);
  const path = await first.budget.importBudget(importSource({ name: 'Example', budget: plan(), formats: FORMATS }));
  await first.budget.open(path);
  return { store, path, ...first };
}

describe('targets on the budgets the screens use', () => {
  it('come across on import, in the importing device’s own file beside the budget', async () => {
    const { store, path, budget } = await imported();
    expect(targetFiles(store, path)).toHaveLength(1);
    const subs = idOf(budget, 'Subscriptions');
    expect(budget.view().targets[subs]?.amount).toBe(45);
    expect(november(budget)?.targets?.[subs]).toMatchObject({ underfunded: 29.51, state: 'underfunded' });
  });

  it('reach another device at its next sync: set, snoozed, removed', async () => {
    const { store, path, budget } = await imported();
    const other = phone(store);
    await other.budget.open(path);
    const fun = idOf(budget, 'Coffee');
    const subs = idOf(budget, 'Subscriptions');
    await budget.opened().setTarget(fun, monthly(500));
    expect(budget.view().targets[fun]?.amount).toBe(500);
    await other.budget.sync();
    expect(other.budget.view().targets[fun]?.amount).toBe(500);

    await other.budget
      .opened()
      .setTarget(subs, { ...(other.budget.view().targets[subs] as Target), snoozed: '2026-11' });
    await budget.sync();
    expect(november(budget)?.targets?.[subs]?.state).toBe('snoozed');

    await budget.opened().setTarget(fun, null);
    await other.budget.sync();
    expect(other.budget.view().targets[fun]).toBeUndefined();
    expect(november(other.budget)?.targets?.[fun]).toBeUndefined();
    // Each device wrote only its own file.
    expect(targetFiles(store, path)).toHaveLength(2);
  });

  it('keep both devices’ edits made before either synced', async () => {
    const { store, path, budget } = await imported();
    const other = phone(store);
    await other.budget.open(path);
    const a = idOf(budget, 'Coffee');
    const b = idOf(budget, 'Subscriptions');
    await budget.opened().setTarget(a, monthly(11));
    await other.budget.opened().setTarget(b, monthly(22));
    await budget.sync();
    await other.budget.sync();
    for (const d of [budget, other.budget]) {
      expect(d.view().targets[a]?.amount).toBe(11);
      expect(d.view().targets[b]?.amount).toBe(22);
    }
  });

  it('are refused offline, changing nothing', async () => {
    const { store, path, budget, origin } = await imported();
    const before = store.snapshot();
    origin.online = false;
    await expect(budget.opened().setTarget(idOf(budget, 'Coffee'), monthly(1))).rejects.toThrow('connection');
    expect(store.snapshot()).toEqual(before);
    expect(targetFiles(store, path)).toHaveLength(1);
  });
});

describe('Quick budget’s Underfunded', () => {
  it('budgets what every target still needs this month, in one change, leaving snoozed ones, and then none is underfunded', async () => {
    const { budget } = await imported();
    const m = november(budget);
    if (!m) throw new Error('no November');
    const needing = Object.entries(m.targets ?? {}).filter(([, t]) => t.state === 'underfunded');
    expect(needing.length).toBeGreaterThan(0);
    // A snoozed target is left as it is (G7).
    const snoozed = Object.entries(m.targets ?? {}).filter(([, t]) => t.state === 'snoozed');
    expect(snoozed.length).toBeGreaterThan(0);
    const fill = underfundedChange(m);
    expect(fill).not.toBeNull();
    budget.opened().change(fill as Change);
    const after = november(budget);
    const nameOf = (id: string) =>
      [...budget.view().categories, ...budget.view().hiddenCategories].find((c) => c.id === id)?.name;
    for (const [id, t] of needing) expect(after?.categories[id][0]).toBeCloseTo(m.categories[id][0] + t.underfunded, 2);
    expect(needing.map(([id]) => [nameOf(id), after?.targets?.[id]?.underfunded])).toEqual(
      needing.map(([id]) => [nameOf(id), 0]),
    );
    for (const [id] of snoozed) expect(after?.categories[id][0]).toBe(m.categories[id][0]);
    expect(underfundedChange(after as Month)).toBeNull();
  });

  // Read off app.ynab.com's Auto-Assign on 2026-11-27, category by category: an overspent category with no target gets
  // its overspending (T-E1-X $100), a card's payment category below zero what it is short (Test Card $570 live, more
  // than its $50 target), and Uncategorized none.
  it('covers overspending too, as nYNAB’s does, and never Uncategorized', async () => {
    const { budget } = await imported();
    const m = november(budget);
    if (!m) throw new Error('no November');
    const fill = underfundedChange(m) as { underfunded: Record<string, number> };
    expect(fill.underfunded[idOf(budget, 'T-E1-X')]).toBe(100);
    // In this older export Test Card is $500 below zero; its overspending is more than its $50 target, so it gets that.
    expect(m.categories[idOf(budget, 'Test Card')][2]).toBe(-500);
    expect(fill.underfunded[idOf(budget, 'Test Card')]).toBe(500);
    expect(fill.underfunded['Category/__Uncategorized__']).toBeUndefined();
    budget.opened().change(fill as unknown as Change);
    const after = november(budget);
    expect(after?.categories[idOf(budget, 'T-E1-X')][2]).toBe(0);
    expect(after?.categories[idOf(budget, 'Test Card')][2]).toBe(0);
  });

  it('is offered for one category, as the amount that meets its target', async () => {
    const { budget } = await imported();
    const m = november(budget);
    const subs = idOf(budget, 'Subscriptions');
    const fills = cellFills(
      budget.view().months,
      '2026-11',
      subs,
      '2026-11-21',
      budget.view().currency,
      m?.targets?.[subs],
    );
    expect(fills[0]).toEqual({ kind: 'underfunded', label: 'Underfunded', amount: 45 });
    // A category whose target is met is offered no such fill.
    const groceries = idOf(budget, '🛒 Groceries');
    expect(
      cellFills(
        budget.view().months,
        '2026-11',
        groceries,
        '2026-11-21',
        budget.view().currency,
        m?.targets?.[groceries],
      ).some((f) => f.kind === 'underfunded'),
    ).toBe(false);
  });

  // The phone's number pad and the category screen's Target card (its Assign button) both read categoryFills, so one
  // tap budgets what the pad's Underfunded fill would, and the target is then met.
  it('is the same Underfunded for the number pad and the Target card, and budgeting it meets the target', async () => {
    const { budget } = await imported();
    const view = budget.view();
    const subs = idOf(budget, 'Subscriptions');
    const fill = categoryFills({ ...view, today: '2026-11-21' }, '2026-11', subs).find((f) => f.kind === 'underfunded');
    expect(fill).toEqual({ kind: 'underfunded', label: 'Underfunded', amount: 45 });
    const now = november(budget)?.categories[subs][0] ?? 0;
    const change = budgetChange(String(fill?.amount), now, '2026-11', subs, view.currency, false, view.rules);
    if (!change || change === 'invalid') throw new Error('no change');
    budget.opened().change(change);
    expect(november(budget)?.targets?.[subs]?.state).not.toBe('underfunded');
    expect(
      categoryFills({ ...budget.view(), today: '2026-11-21' }, '2026-11', subs).some((f) => f.kind === 'underfunded'),
    ).toBe(false);
  });
});
