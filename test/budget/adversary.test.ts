// Callers that use the budget's interface legally and still get it wrong: a row kept from an older view, a
// history entry from another budget, a budget opened while another one syncs. Each must be harmless.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import type { MemoryIO } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { listen } from '../support/receipts';
import { GROCERIES, sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~11111111.ynab4';
const draft = {
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo: 'milk',
  cleared: false,
  flag: null,
};
const live = (io: MemoryIO) =>
  [...io.files]
    .filter(([k]) => k.endsWith('.ydiff') && !k.startsWith(DESKTOP))
    .flatMap(([, c]) => JSON.parse(c).items as Record<string, unknown>[]);

/** Two budgets in one folder: the sample one, and a copy of it under another name. */
function twoBudgets() {
  const io = sampleBudget();
  for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
  return io;
}

describe('a careless caller', () => {
  it('deletes a transaction from a row it kept from before the transaction was sent', async () => {
    const io = sampleBudget();
    const budget = createBudget(new Origin(io).tab());
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ add: draft });
    const row = budget.view().unsent[0];
    await budget.sync(); // the transaction goes up; `row` still says it waits
    budget.change({ remove: row.id });
    await budget.sync();
    expect(
      live(io)
        .filter((i) => i.memo === 'milk')
        .pop()?.isTombstone,
    ).toBe(true);
  });

  it('undoes, with an entry from one budget, nothing in another', async () => {
    const budget = createBudget(new Origin(twoBudgets()).tab());
    budget.open(BUDGET);
    await budget.sync();
    const receipts = listen(budget);
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    const entry = receipts.entry();
    await budget.sync();
    budget.open(OTHER);
    await budget.sync();
    budget.change({ budget: 90, month: '2026-10', categoryId: GROCERIES });
    budget.undoOrRedo(entry); // meant for the first budget
    expect(budget.view().months.find((m) => m.month === '2026-10')!.categories[GROCERIES][0]).toBe(90);
  });

  it('syncs a budget opened while another one is syncing', async () => {
    const budget = createBudget(new Origin(twoBudgets()).tab());
    budget.open(BUDGET); // starts syncing it
    budget.open(OTHER);
    await budget.sync();
    expect(budget.view()).toMatchObject({ path: OTHER, loaded: true, status: { kind: 'ok' } });
  });
});
