// What earlier versions left on the phone (src/engine/budget/session/journal.ts): a change they never sent is shown to the
// person and kept until discarded; anything else is removed without a word; this version's own data is never touched.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { add, offlinePhone } from '../support/phone';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

const PHONE = '/YNAB/Two~D293CE43.ynab4';
const txn = { payee: 'Corner shop', amount: -4 };

/** A phone holding exactly what the given raw keys say (the app's prefix included in each key). */
function phoneWith(raw: Record<string, string>) {
  const origin = new Origin(sampleBudget());
  for (const [k, v] of Object.entries(raw)) origin.data.set(k, v);
  return origin;
}

describe('what an earlier version left, and nothing unsent in it', () => {
  it('is removed without a word, and nothing is shown', () => {
    const origin = phoneWith({
      'dollar-duty.history': JSON.stringify([{ label: 'Old change' }]),
      'dollar-duty.sent': '[]',
      'dollar-duty.letters': '{}',
      'dollar-duty.lists': '[]',
    });
    const budget = createBudget(origin.tab());
    expect(['history', 'sent', 'letters', 'lists'].filter((k) => origin.data.has(`dollar-duty.${k}`))).toEqual([]);
    expect(budget.view().earlierChanges).toBe(0);
  });

  it('per budget, an earlier version’s record with no unsent change is removed with its history', () => {
    const origin = phoneWith({
      'dollar-duty.phones': JSON.stringify([PHONE]),
      [`dollar-duty.phone:${PHONE}`]: JSON.stringify({
        queue: { transactions: [], budgets: [], edits: [], notes: [] },
        history: { entries: [] },
      }),
    });
    const budget = createBudget(origin.tab());
    expect(origin.data.has(`dollar-duty.phone:${PHONE}`)).toBe(false);
    expect(origin.data.has('dollar-duty.phones')).toBe(false);
    expect(budget.view().earlierChanges).toBe(0);
  });
});

describe('an unsent change an earlier version left', () => {
  it('is counted and kept until the person discards it', () => {
    const origin = phoneWith({ 'dollar-duty.queue': JSON.stringify([txn, txn]) });
    const budget = createBudget(origin.tab());
    expect(budget.view().earlierChanges).toBe(2);
    expect(origin.data.has('dollar-duty.queue')).toBe(true);
  });

  it('is counted per budget too, in an earlier version’s record', () => {
    const origin = phoneWith({
      'dollar-duty.phones': JSON.stringify([PHONE]),
      [`dollar-duty.phone:${PHONE}`]: JSON.stringify({
        queue: { transactions: [txn], budgets: [], edits: [], notes: [] },
        history: { entries: [] },
      }),
    });
    expect(createBudget(origin.tab()).view().earlierChanges).toBe(1);
  });

  it('is removed when the person discards it, and the count goes to zero', () => {
    const origin = phoneWith({
      'dollar-duty.queue': JSON.stringify([txn]),
      'dollar-duty.phones': JSON.stringify([PHONE]),
      [`dollar-duty.phone:${PHONE}`]: JSON.stringify({
        queue: { transactions: [txn], budgets: [], edits: [], notes: [] },
        history: { entries: [] },
      }),
    });
    const budget = createBudget(origin.tab());
    budget.discardEarlier();
    expect(budget.view().earlierChanges).toBe(0);
    expect(
      [...origin.data.keys()].filter(
        (k) => k.startsWith('dollar-duty.queue') || k.includes('phone:') || k === 'dollar-duty.phones',
      ),
    ).toEqual([]);
  });
});

describe('this version’s own data', () => {
  it('is never counted or removed: a change waiting here survives a reload', async () => {
    const p = await offlinePhone(sampleBudget());
    p.change(add({ amount: -5 }));
    const again = createBudget(p.origin.tab());
    expect(again.view().earlierChanges).toBe(0);
    expect(again.view().waiting).toBe(1);
    expect(p.origin.data.has('dollar-duty.open')).toBe(true);
    expect(again.view().path).toBe(BUDGET);
  });
});

describe('the settings an earlier version kept', () => {
  it('a field this version does not know is ignored, and dropped on the next save', () => {
    const origin = phoneWith({ 'dollar-duty.settings': JSON.stringify({ defaultAccountId: 'VISA', haptics: false }) });
    expect(origin.settings.prefs.get()).not.toHaveProperty('defaultAccountId');
    expect(origin.settings.prefs.get().haptics).toBe(false);
    origin.settings.prefs.set({ haptics: true });
    expect(origin.data.get('dollar-duty.settings')).not.toContain('defaultAccountId');
  });
});
