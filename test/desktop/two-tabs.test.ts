// The desktop view and the phone view open at once in one browser: two tabs of one origin, one device in the budget.
// Each makes its changes through its own screens' code (the desktop's model, the phone's entry form) and both sync at
// the same time; YNAB 4 on the computer then loads every change once, and neither tab has anything left waiting.
import { expect, it, vi } from 'vitest';
import type { Entity } from '../../src/engine/sync';
import { openFolder } from '../../src/engine/sync';
import { budgetChange as budgetCell } from '../../src/engine/edit';
import { addChange, blankRow } from '../../src/desktop/model/register';
import { deriveEntry, draftOf, entryReducer, initialForm } from '../../src/ui/sheets/entry/entry-form';
import { ACCOUNT, BUDGET, loadFixture } from '../support/fixture';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const DINING = 'A19';

async function openTab(origin: Origin) {
  const budget = createBudget(origin.tab());
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  return budget;
}

it('a change from each view, synced at once, reaches desktop once each', async () => {
  const io = loadFixture();
  const origin = new Origin(io);
  origin.data.set('dollar-duty.open', BUDGET);
  const desktopTab = await openTab(origin);
  const phoneTab = await openTab(origin);
  expect(desktopTab.view().device).toBe(phoneTab.view().device);

  // The desktop view: a transaction typed into the new-transaction row, and a budgeted cell.
  const v = desktopTab.view();
  const row = {
    ...blankRow(ACCOUNT, '2026-10-15'),
    payee: { payee: { id: null, name: 'Corner Cafe' } },
    categoryId: DINING,
    outflow: '4.50',
    memo: 'from desktop view',
  };
  const made = addChange(row, v);
  expect(made).not.toBeNull();
  expect(desktopTab.change(made?.change as never).saved).toBe(true);
  const month = v.months.find((m) => m.month === '2026-10') ?? v.months[v.months.length - 1];
  const cell = budgetCell('123.45', month.categories[DINING]?.[0] ?? 0, month.month, DINING, v.currency);
  expect(desktopTab.change(cell as never).saved).toBe(true);

  // The phone view: a transaction from its entry form.
  const pv = phoneTab.view();
  const form = [{ type: 'amount', text: '7' } as const, { type: 'memo', memo: 'from phone view' } as const].reduce(
    entryReducer,
    initialForm(null, ACCOUNT, pv.today, '2026-10-16'),
  );
  expect(phoneTab.change({ add: draftOf(form, deriveEntry(form, pv)) }).saved).toBe(true);

  await Promise.all([desktopTab.sync(), phoneTab.sync()]);
  expect(desktopTab.view().waiting).toBe(0);
  expect(phoneTab.view().waiting).toBe(0);

  const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
  const items = [...desktop.entities.values()] as (Entity & {
    memo?: string;
    budgeted?: number;
    categoryId?: string;
    month?: string;
  })[];
  const memos = items
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone && /from (desktop|phone) view/.test(String(e.memo)))
    .map((e) => e.memo);
  expect(memos.sort()).toEqual(['from desktop view', 'from phone view']);
  // YNAB 4 keeps a month's budgeted amounts as monthlyCategoryBudget items of its monthlyBudget (MB/yyyy-mm).
  const budgeted = items.filter(
    (e) =>
      e.entityType === 'monthlyCategoryBudget' &&
      e.categoryId === DINING &&
      String((e as { parentMonthlyBudgetId?: string }).parentMonthlyBudgetId) === `MB/${month.month}`,
  );
  expect(budgeted.map((e) => e.budgeted)).toEqual([123.45]);
});
