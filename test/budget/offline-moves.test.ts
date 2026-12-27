// Moving money is a move: "100 from Groceries to Dining", made on what the phone saw. Made offline, it reaches the
// budget after desktop may have budgeted those categories itself. It must move the amount on top of what desktop did,
// not put back the totals the phone saw (which quietly undoes desktop's budgeting). Setting a category to an amount
// stays what it says: that amount.
import { describe, expect, it } from 'vitest';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { listen } from '../support/receipts';
import { DINING, desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';

const MONTH = '2026-10';
const cell = (categoryId: string) => `MCB/${MONTH}/${categoryId}`;

/** Desktop budgets `amount` in a category this month, as a diff after everything the folder holds now. */
async function desktopBudgets(io: MemoryIO, categoryId: string, amount: number) {
  const known = (await openFolder(io, BUDGET, { as: 'desktop' })).knowledge;
  const v = known.get('A');
  const start = known.toString();
  const end = start.replace(`A-${v}`, `A-${v + 1}`);
  io.files.set(
    `${DESKTOP}/${start}_A-${v + 1}.ydiff`,
    JSON.stringify({
      shortDeviceId: 'A',
      startVersion: start,
      endVersion: end,
      items: [
        {
          entityType: 'monthlyCategoryBudget',
          entityId: cell(categoryId),
          entityVersion: `A-${v + 1}`,
          categoryId,
          parentMonthlyBudgetId: `MB/${MONTH}`,
          budgeted: amount,
          overspendingHandling: null,
          note: null,
          isTombstone: false,
        },
      ],
    }),
  );
}

const onDesktop = async (io: MemoryIO, categoryId: string) =>
  Number((await openFolder(io, BUDGET, { as: 'desktop' })).entities.get(cell(categoryId))?.budgeted ?? 0);

async function phone(): Promise<{ io: MemoryIO; origin: Origin; budget: Budget }> {
  const io = sampleBudget();
  const origin = new Origin(io);
  const budget = createBudget(origin.tab());
  budget.open(BUDGET);
  await budget.sync();
  expect(desktopVersion()).toBeGreaterThan(0);
  return { io, origin, budget };
}

describe('money moved while desktop budgets the same categories', () => {
  it('moves the amount on top of what desktop budgeted meanwhile', async () => {
    const { io, origin, budget } = await phone();
    const groceries = await onDesktop(io, GROCERIES);
    origin.online = false;
    budget.change({ move: 100, month: MONTH, from: GROCERIES, to: DINING });
    await desktopBudgets(io, DINING, 1000);
    origin.online = true;
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(await onDesktop(io, DINING)).toBe(1100);
    expect(await onDesktop(io, GROCERIES)).toBe(groceries - 100);
  });

  it('its undo still refuses once desktop budgeted those categories since (docs/undo-redo-spec.md), and is fine otherwise', async () => {
    const { io, budget } = await phone();
    const groceries = await onDesktop(io, GROCERIES);
    const receipts = listen(budget);
    budget.change({ move: 100, month: MONTH, from: GROCERIES, to: DINING });
    const moved = receipts.entry();
    await budget.sync();
    budget.undoOrRedo(moved);
    expect(receipts.last()).toEqual({ kind: 'undone', entry: moved });
    await budget.sync();
    expect([await onDesktop(io, GROCERIES), await onDesktop(io, DINING)]).toEqual([groceries, 0]);
    budget.undoOrRedo(moved);
    expect(receipts.last()).toEqual({ kind: 'redone', entry: moved });
    await budget.sync();
    await desktopBudgets(io, DINING, 500);
    await budget.sync();
    budget.undoOrRedo(moved);
    expect(receipts.last()).toEqual({ kind: 'refused', verb: 'undo' });
    await budget.sync();
    expect([await onDesktop(io, GROCERIES), await onDesktop(io, DINING)]).toEqual([groceries - 100, 500]);
  });

  it('setting a category to an amount sets that amount, whatever desktop budgeted meanwhile', async () => {
    const { io, origin, budget } = await phone();
    origin.online = false;
    budget.change({ budget: 250, month: MONTH, categoryId: DINING });
    await desktopBudgets(io, DINING, 1000);
    origin.online = true;
    await budget.sync();
    expect(await onDesktop(io, DINING)).toBe(250);
  });

  it('shows a waiting move on top of what was synced, once', async () => {
    const { budget } = await phone();
    const before = budget.view().months.find((m) => m.month === MONTH)!.categories[DINING]?.[0] ?? 0;
    budget.change({ move: 100, month: MONTH, from: GROCERIES, to: DINING });
    expect(budget.view().months.find((m) => m.month === MONTH)!.categories[DINING][0]).toBe(before + 100);
  });
});
