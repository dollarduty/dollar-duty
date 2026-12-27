// A write to the phone's storage can fail (quota exceeded, Safari's limits). The tap must not throw, the stored record
// must stay as it was, and nothing may be shown as saved that was not written.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { listen } from '../support/receipts';
import { GROCERIES, sampleBudget } from '../support/sample-budget';
import type { MemoryIO } from '../../src/engine/sync';

const draft = (over: object = {}) => ({
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo: 'milk',
  cleared: false,
  flag: null,
  ...over,
});

/** An open budget whose storage can be made to refuse writes, as a full one does. */
async function opened() {
  const origin = new Origin(sampleBudget() as MemoryIO);
  const env = origin.tab();
  let full = false;
  const budget = createBudget({
    ...env,
    journal: {
      ...env.journal,
      setItem: (k, v) => {
        if (full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        env.journal.setItem(k, v);
      },
    },
  });
  budget.open(BUDGET);
  await budget.sync();
  const stored = () => JSON.stringify([...origin.data].sort());
  const transactions = () => budget.view().accounts.flatMap((a) => a.transactions);
  return { budget, origin, stored, transactions, fill: () => (full = true), free: () => (full = false) };
}

describe('a write the phone refuses', () => {
  it('saves an entry and shows it as waiting when storage has room', async () => {
    const { budget, transactions } = await opened();
    const receipts = listen(budget);
    budget.change({ add: draft() });
    expect(transactions().find((t) => t.memo === 'milk')).toMatchObject({ state: 'waiting' });
    expect(receipts.last()).toMatchObject({ kind: 'recorded' });
    expect(budget.view().status.kind).not.toBe('error');
  });

  it('does not throw out of change() when storage is full, and says so in the status', async () => {
    const { budget, fill } = await opened();
    fill();
    expect(() => budget.change({ add: draft() })).not.toThrow();
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'not-saved', reason: expect.stringMatching(/quota/i) },
    });
  });

  it('change() reports saved, or why not, so the entry sheet can react', async () => {
    const { budget, fill, free } = await opened();
    expect(budget.change({ add: draft({ memo: 'kept' }) })).toEqual({ saved: true });
    fill();
    expect(budget.change({ add: draft({ memo: 'refused' }) })).toMatchObject({
      saved: false,
      problem: { kind: 'not-saved', reason: expect.stringMatching(/quota/i) },
    });
    free();
    expect(budget.change({ add: draft({ memo: 'kept again' }) })).toEqual({ saved: true });
  });

  it('rolls back: the stored record and the shown view are what they were before the failed write', async () => {
    const { budget, stored, transactions, fill } = await opened();
    budget.change({ add: draft({ memo: 'first' }) });
    const storedBefore = stored();
    const shownBefore = transactions().map((t) => ({ id: t.id, memo: t.memo, state: t.state }));
    fill();
    budget.change({ add: draft({ memo: 'second' }) });
    expect(stored()).toBe(storedBefore);
    expect(transactions().map((t) => ({ id: t.id, memo: t.memo, state: t.state }))).toEqual(shownBefore);
  });

  it('shows no entry as saved and sends no receipt for a write that failed', async () => {
    const { budget, transactions, fill } = await opened();
    const receipts = listen(budget);
    fill();
    budget.change({ add: draft({ memo: 'lost' }) });
    expect(transactions().some((t) => t.memo === 'lost')).toBe(false);
    expect(receipts.all).toEqual([]);
  });

  it('does not throw out of undo when storage is full, and keeps the entry as it was', async () => {
    const { budget, stored, transactions, fill } = await opened();
    const receipts = listen(budget);
    budget.change({ add: draft() });
    const entry = receipts.entry();
    const storedBefore = stored();
    const shownBefore = transactions().map((t) => ({ id: t.id, memo: t.memo, state: t.state }));
    receipts.all.length = 0;
    fill();
    expect(() => budget.undoOrRedo(entry)).not.toThrow();
    expect(stored()).toBe(storedBefore);
    expect(transactions().map((t) => ({ id: t.id, memo: t.memo, state: t.state }))).toEqual(shownBefore);
    expect(receipts.all).toEqual([]);
    expect(budget.view().status).toMatchObject({ kind: 'error' });
  });

  it('writes the next entry once storage has room again', async () => {
    const { budget, transactions, fill, free } = await opened();
    fill();
    budget.change({ add: draft({ memo: 'refused' }) });
    free();
    budget.change({ add: draft({ memo: 'kept' }) });
    expect(transactions().map((t) => t.memo)).toEqual(expect.arrayContaining(['kept']));
    expect(transactions().some((t) => t.memo === 'refused')).toBe(false);
  });
});
