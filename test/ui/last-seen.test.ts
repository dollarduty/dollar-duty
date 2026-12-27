// @vitest-environment happy-dom
// What this phone last showed of a budget (src/ui/context/last-seen.ts), kept in its settings so the next open draws the same
// screen with bars for the figures: kept across a page load, per budget, the last few only, and with nothing of the
// figures or notes a screen could show.
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createSettings } from '../../src/engine/prefs';
import { demoPhone, ready } from '../../src/ui/fixtures/demo';
import { lastSeenAccounts, lastSeenBudget, lastSeenStore } from '../../src/ui/context/last-seen';

/** The phone's settings as a fresh page load sees them. */
const phone = () => createSettings(localStorage, { prefix: 'dollar-duty.', defaultAppKey: '' });

async function demoView() {
  const { budgets } = demoPhone();
  return (await ready(budgets)).opened().view();
}

describe('what this phone last showed', () => {
  afterEach(() => localStorage.clear());

  it('reads back, on a new page load, the month and accounts it kept', async () => {
    const view = await demoView();
    const month = view.months.at(-1)?.month ?? '';
    const budget = lastSeenBudget(view, month);
    expect(budget).not.toBeNull();
    if (!budget) return;
    lastSeenStore(phone()).keepBudget(view.path, view.currency, budget);
    lastSeenStore(phone()).keepAccounts(view.path, view.currency, lastSeenAccounts(view));

    const read = lastSeenStore(phone());
    const seen = read.budget(view.path);
    expect(seen?.month).toBe(month);
    expect(seen?.categories.map((c) => c.name)).toEqual(view.categories.map((c) => c.name));
    expect(Object.keys(seen?.summary.categories ?? {})).toEqual(Object.keys(budget.summary.categories));
    expect(seen?.currency.format(1234.5)).toBe(view.currency.format(1234.5));
    expect(read.accounts(view.path)?.accounts.map((a) => a.name)).toEqual(view.accounts.map((a) => a.name));
    expect(read.budget('/YNAB/Other.ynab4')).toBeNull();
  });

  it('keeps no account balance, transaction or note, and no note’s words', async () => {
    const view = await demoView();
    const accounts = lastSeenAccounts(view);
    for (const a of [...accounts.accounts, ...accounts.hiddenAccounts]) {
      expect([a.balance, a.cleared, a.uncleared, a.reconciled]).toEqual([0, 0, 0, 0]);
      expect(a.transactions).toEqual([]);
      expect(a.note).toBe('');
    }
    const month = { ...view.months[0], note: 'Paid rent early', notes: { someCategory: 'Ask about the refund' } };
    const budget = lastSeenBudget({ ...view, months: [month] }, month.month);
    expect(budget?.summary.note).toBe('');
    expect(budget?.summary.notes).toEqual({ someCategory: ' ' });
  });

  it('keeps the three budgets opened last', async () => {
    const view = await demoView();
    const budget = lastSeenBudget(view, view.months[0].month);
    if (!budget) throw new Error('no month');
    const store = lastSeenStore(phone());
    for (const path of ['/a', '/b', '/c', '/d']) store.keepBudget(path, view.currency, budget);
    expect(['/a', '/b', '/c', '/d'].map((p) => store.budget(p) !== null)).toEqual([false, true, true, true]);
  });

  it('reads nothing a different version of the app kept', async () => {
    localStorage.setItem(
      'dollar-duty.last-seen',
      JSON.stringify({
        budgets: { '/a': { v: 0, at: 1, currency: { locale: 'en_US', iso: null, dateLocale: 'en_US' }, budget: {} } },
      }),
    );
    expect(lastSeenStore(phone()).budget('/a')).toBeNull();
  });
});
