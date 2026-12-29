// @vitest-environment happy-dom
// The desktop register in YNAB's layout: the header's Cleared + Uncleared = Working, and a row's
// category as "Group: Category". Every figure is the engine's; All accounts adds the open accounts' own, and its working
// balance is the sidebar's All accounts total to the last minor unit.
import '../support/dom';
import { describe, expect, test } from 'vitest';
import { categoryLabel } from '../../src/desktop/model/register';
import { registerBalances } from '../../src/engine/budget/totals';
import type { BudgetView } from '../../src/engine/budget/session';
import type { Transaction } from '../../src/engine/budget/model';
import { adversarialPhone, SETS } from '../../src/ui/fixtures/adversarial';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'account', entityId: 'INV', accountName: 'Brokerage', onBudget: false, sortableIndex: 1 },
  { entityType: 'account', entityId: 'OLD', accountName: 'Old card', onBudget: true, hidden: true, sortableIndex: 2 },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -0.1,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: -0.2,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T3',
    accountId: 'INV',
    date: '2026-10-02',
    amount: 1000.3,
    payeeId: 'P1',
    categoryId: null,
    cleared: 'Reconciled',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T4',
    accountId: 'OLD',
    date: '2026-10-02',
    amount: -5,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Uncleared',
    accepted: true,
  },
];

const small = async () => (await offlinePhone(desktopBudget(ENTITIES))).budget.view();
const viewOf = async (...sets: Parameters<typeof adversarialPhone>) =>
  (await adversarialPhone(...sets)).budgets.opened().view();

/** The header's three figures add up, and All accounts' working balance is the sidebar's, closed accounts' with it. */
function holds(v: BudgetView) {
  const all = registerBalances(v, null);
  expect(v.currency.sign(all.working - v.accountTotals.all - v.accountTotals.hidden)).toBe(0);
  expect(v.currency.sign(all.cleared + all.uncleared - all.working)).toBe(0);
  for (const a of v.accounts)
    expect(registerBalances(v, a)).toEqual({
      cleared: a.cleared,
      uncleared: a.uncleared,
      working: a.balance,
      reconciled: a.reconciled,
    });
}

describe('the register header: Cleared + Uncleared = Working', () => {
  test("one account's own three balances", async () => {
    const v = await small();
    const chk = v.accounts.find((a) => a.id === 'CHK');
    expect(chk && registerBalances(v, chk)).toEqual({ cleared: -0.1, uncleared: -0.2, working: -0.3, reconciled: 0 });
  });
  test('All accounts adds every account whose rows it lists, off budget and closed too, with no float dust', async () => {
    const v = await small();
    expect(registerBalances(v, null)).toEqual({ cleared: 1000.2, uncleared: -5.2, working: 995, reconciled: 1000.3 });
    holds(v);
  });
  test.each([
    ['the demo', []],
    ['three-decimal dinars with a cent', [SETS.kwd, SETS.cent]],
    ['yen', [SETS.jpy]],
    ['the largest amounts, overspent', [SETS.huge, SETS.overspent]],
  ] as const)('holds on %s', async (_, sets) => holds(await viewOf(...sets)), 20_000);
});

describe("a row's category, as YNAB writes it", () => {
  const row = (over: Partial<Transaction>) =>
    ({ categoryId: 'C1', category: 'Rent', split: false, transferAccountId: null, ...over }) as Transaction;
  test('"Group: Category" for a budget category', async () => {
    expect(categoryLabel(row({}), (await small()).categories)).toBe('Bills: Rent');
    // New YNAB's register: the name alone.
    expect(categoryLabel(row({}), (await small()).categories, true)).toBe('Rent');
  });
  test("the engine's own words for income, a split, a transfer and none", async () => {
    const { categories } = await small();
    expect(
      categoryLabel(row({ categoryId: 'Category/__ImmediateIncome__', category: 'Income for November' }), categories),
    ).toBe('Income for November');
    expect(
      categoryLabel(row({ split: true, categoryId: 'Category/__Split__', category: 'Split (2)' }), categories),
    ).toBe('Split (2)');
    expect(categoryLabel(row({ categoryId: null, category: 'Transfer', transferAccountId: 'INV' }), categories)).toBe(
      'Transfer',
    );
    expect(categoryLabel(row({ categoryId: null, category: '' }), categories)).toBe('');
  });
});
