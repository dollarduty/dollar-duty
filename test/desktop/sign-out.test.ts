// The desktop's sign-out (src/desktop/app/sign-out.ts): what waits is synced first; if it cannot be, the person is told
// why and what would be lost; leaving drops the token, then stops every sync, then empties the browser.
import { describe, expect, it, vi } from 'vitest';
import type { BudgetView, Budgets } from '../../src/engine/budget/session';
import type { Account } from '../../src/engine/prefs/device';
import { leave, syncBeforeSignOut } from '../../src/desktop/app/sign-out';

type Waiting = Pick<BudgetView, 'name' | 'waiting' | 'waitingElsewhere'>;

/** Budgets whose waiting changes are `before` until syncAll runs, then `after`, with syncAll resolving to `left`. */
function budgets(before: Waiting, after: Waiting, left: Awaited<ReturnType<Budgets['syncAll']>> = null) {
  let now = before;
  const syncAll = vi.fn(async () => {
    now = after;
    return left;
  });
  return { b: { opened: () => ({ view: () => now }), syncAll } as unknown as Budgets, syncAll };
}

const none: Waiting = { name: 'Home', waiting: 0, waitingElsewhere: [] };
const two: Waiting = { name: 'Home', waiting: 2, waitingElsewhere: [] };

describe('signing out of the desktop', () => {
  it('signs out at once when nothing waits, without syncing', async () => {
    const { b, syncAll } = budgets(none, none);
    expect(await syncBeforeSignOut(b)).toBeNull();
    expect(syncAll).not.toHaveBeenCalled();
  });

  it('syncs what waits first, and goes ahead once it is sent', async () => {
    const { b, syncAll } = budgets(two, none);
    expect(await syncBeforeSignOut(b)).toBeNull();
    expect(syncAll).toHaveBeenCalledOnce();
  });

  it('warns, offline, that what waits would be discarded', async () => {
    const { b } = budgets(two, two, { kind: 'offline' });
    expect(await syncBeforeSignOut(b)).toEqual({
      why: "Couldn't sync: you're offline.",
      warning: '2 changes not synced yet will be discarded.',
    });
  });

  it('names every budget that still has something waiting', async () => {
    const elsewhere: Waiting = { name: 'Home', waiting: 1, waitingElsewhere: [{ name: 'Other', waiting: 3 }] };
    const { b } = budgets(elsewhere, elsewhere, { kind: 'unsendable' });
    expect((await syncBeforeSignOut(b))?.warning).toBe(
      '1 change in Home and 3 changes in Other not synced yet will be discarded.',
    );
  });

  it('drops the token, then stops every sync, then empties the browser', async () => {
    const order: string[] = [];
    const account = {
      signOut: () => order.push('token'),
      forgetBrowser: async () => void order.push('browser'),
    } as unknown as Account;
    const b = { forget: () => order.push('syncs') } as unknown as Budgets;
    await leave(b, account);
    expect(order).toEqual(['token', 'syncs', 'browser']);
  });
});
