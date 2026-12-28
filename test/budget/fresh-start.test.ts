// Make a Fresh Start: a new budget made from the open one through the importer (Budgets.importBudget), the open one
// left byte for byte as it was. Every account starts today with one cleared Starting Balance equal to its working
// balance, nothing is assigned, and Ready to Assign is what those starting balances give: a debt account's debt goes
// to its Pre-YNAB Debt category (on new YNAB's rules, the card's payment category), not to Ready to Assign.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../harness/validator';
import type { BudgetView } from '../../src/engine/budget/session';
import { ACCOUNT_TYPES, type AccountType } from '../../src/engine/core/schema';
import { type NynabBudget, parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { budget as household } from '../import/household';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-11-28';
const example = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

/**
 * The household budget with a closed account holding nothing, which a fresh start leaves out. Its months don't add up
 * as new YNAB's would, which new YNAB's rules refuse, so there it comes without them.
 */
function householdWithClosed(rules: 'ynab4' | 'nynab'): NynabBudget {
  const b = household();
  if (rules === 'nynab') b.months = [];
  b.accounts.push({
    id: 'shut',
    name: 'Shut',
    type: 'savings',
    on_budget: true,
    closed: true,
    deleted: false,
    cleared_balance: 0,
    uncleared_balance: 0,
    balance: 0,
  });
  return b;
}

async function opened(source: NynabBudget, rules: 'ynab4' | 'nynab') {
  const store = new MemoryIO();
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 28, 12).getTime();
  // Each budget is checked as its own device's (the validator follows one device), so each gets its own tab.
  const tab = () =>
    createBudget(
      origin.tab(
        new ValidatingIO(store, {
          shapes: null,
          unverified: 'collect',
          may: { create: true, rules: true, targets: true, loans: true, flags: true, lines: true },
        }),
      ),
    );
  const budget = tab();
  const path = await budget.importBudget(importSource({ name: 'Household', budget: source, formats: FORMATS, rules }));
  await budget.open(path);
  await budget.sync();
  return { store, budget, path, fresh: tab() };
}

const isDebt = (type: string) => ACCOUNT_TYPES[type as AccountType]?.asset === false;
const thisMonth = (v: BudgetView) => v.months.find((m) => m.month === TODAY.slice(0, 7));

/** What YNAB shows as Ready to Assign after the fresh start: every on-budget starting balance, debts aside. */
const expectedReadyToAssign = (v: BudgetView) =>
  Math.round(
    [...v.accounts, ...v.hiddenAccounts]
      .filter((a) => a.onBudget && !(isDebt(a.type) && a.balance < 0))
      .reduce((n, a) => n + a.balance * 100, 0),
  ) / 100;

describe.each([['ynab4'], ['nynab']] as const)('Make a Fresh Start on %s rules', (rules) => {
  for (const [label, source] of [
    ['the household budget', householdWithClosed],
    ['the example plan', example],
  ] as const) {
    it(`makes a new budget from ${label} with today's balances, nothing assigned, and the old one untouched`, async () => {
      const { store, budget, path, fresh } = await opened(source(rules), rules);
      const before = budget.view();
      const files = [...store.snapshot()].filter(([k]) => k.startsWith(path));

      const plan = budget.opened().freshStart();
      expect(plan).not.toBeNull();
      if (!plan) return;
      expect(plan.rules).toBe(rules);
      const made = await fresh.importBudget(importSource(plan));
      expect(made).not.toBe(path);

      // The old budget, byte for byte.
      expect([...store.snapshot()].filter(([k]) => k.startsWith(path))).toEqual(files);

      await fresh.open(made);
      await fresh.sync();
      const after = fresh.view();
      expect(after.rules).toBe(rules);
      expect(after.currency).toEqual(before.currency);

      // Every account with money, closed ones too; a closed one holding nothing is left out.
      const kept = [...before.accounts, ...before.hiddenAccounts.filter((a) => a.balance !== 0)];
      const row = (a: BudgetView['accounts'][number]) => ({
        name: a.name,
        onBudget: a.onBudget,
        hidden: a.hidden,
        balance: a.balance,
      });
      expect([...after.accounts, ...after.hiddenAccounts].map(row)).toEqual(kept.map(row));
      for (const a of [...after.accounts, ...after.hiddenAccounts]) {
        expect([a.name, a.cleared, a.uncleared]).toEqual([a.name, a.balance, 0]);
      }
      // One Starting Balance each, dated today, cleared.
      for (const a of after.accounts) {
        expect(a.transactions.map((t) => [t.date, t.payee, t.cleared])).toEqual([[TODAY, 'Starting Balance', true]]);
      }

      // Nothing assigned, and Ready to Assign is the starting balances, debts aside.
      for (const m of after.months) expect([m.month, m.budgeted]).toEqual([m.month, 0]);
      expect(thisMonth(after)?.availableToBudget).toBe(expectedReadyToAssign(before));

      // A debt account's debt: on YNAB 4's rules in its Pre-YNAB Debt category, carried as YNAB 4 carries it; on new
      // YNAB's, the card's payment category holds nothing yet.
      const debts = [...after.accounts, ...after.hiddenAccounts].filter(
        (a) => a.onBudget && isDebt(a.type) && a.balance < 0,
      );
      const debtGroup = after.groups.find((g) => g.debt);
      for (const a of debts) {
        const c = debtGroup?.categories.find((k) => k.name === a.name);
        expect([a.name, thisMonth(after)?.categories[c?.id ?? '']]).toEqual([
          a.name,
          rules === 'ynab4' ? [0, a.balance, a.balance, 'carry'] : [0, 0, 0],
        ]);
      }

      // The same groups and categories, hidden ones hidden; targets kept.
      const names = (v: BudgetView) =>
        v.groups.filter((g) => !g.debt).map((g) => [g.name, g.categories.map((c) => c.name)]);
      expect(names(after)).toEqual(names(before));
      expect(after.hiddenCategories.map((c) => c.name).sort()).toEqual(
        before.hiddenCategories.map((c) => c.name).sort(),
      );
      const targeted = (v: BudgetView) => {
        const all = [...v.categories, ...v.hiddenCategories, ...v.groups.flatMap((g) => g.categories)];
        return Object.entries(v.targets)
          .map(([id, t]) => [all.find((c) => c.id === id)?.name ?? id, t])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      };
      expect(targeted(after)).toEqual(targeted(before));
    });
  }
});
