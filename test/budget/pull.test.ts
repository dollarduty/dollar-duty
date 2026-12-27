// A budget left open takes in what desktop or the phone did, without a change here to start a sync: when the window
// comes back to the front, and every few minutes while it is in sight (engine/budget/session/pull.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PULL_EVERY_MS, PULL_ON_RETURN_MS, wakeSyncs } from '../../src/engine/budget/session/pull';
import { createBudget } from '../support/one-budget';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';

afterEach(() => vi.useRealTimers());

describe('wakeSyncs', () => {
  const at = { online: true, waiting: 0, lastTried: 1_000_000, now: 1_000_000 };

  it('syncs when the network comes back, whatever the last sync', () => {
    expect(wakeSyncs({ ...at, reason: 'online' })).toBe(true);
  });

  it('coming back to the window syncs once the last sync is half a minute old', () => {
    expect(wakeSyncs({ ...at, reason: 'visible', now: at.lastTried + PULL_ON_RETURN_MS - 1 })).toBe(false);
    expect(wakeSyncs({ ...at, reason: 'visible', now: at.lastTried + PULL_ON_RETURN_MS })).toBe(true);
  });

  it('a tick syncs once the last sync is five minutes old', () => {
    expect(wakeSyncs({ ...at, reason: 'tick', now: at.lastTried + PULL_EVERY_MS - 1 })).toBe(false);
    expect(wakeSyncs({ ...at, reason: 'tick', now: at.lastTried + PULL_EVERY_MS })).toBe(true);
  });

  it('something waiting goes up at once, and a budget never synced syncs', () => {
    expect(wakeSyncs({ ...at, reason: 'tick', waiting: 1 })).toBe(true);
    expect(wakeSyncs({ ...at, reason: 'visible', waiting: 1 })).toBe(true);
    expect(wakeSyncs({ ...at, reason: 'tick', lastTried: null })).toBe(true);
  });

  it('offline, only coming back with something waiting syncs, to say so', () => {
    const off = { ...at, online: false, now: at.lastTried + PULL_EVERY_MS };
    expect(wakeSyncs({ ...off, reason: 'tick' })).toBe(false);
    expect(wakeSyncs({ ...off, reason: 'visible' })).toBe(false);
    expect(wakeSyncs({ ...off, reason: 'tick', waiting: 1 })).toBe(false);
    expect(wakeSyncs({ ...off, reason: 'visible', waiting: 1 })).toBe(true);
  });

  it('a clock set back does not wait', () => {
    expect(wakeSyncs({ ...at, reason: 'tick', now: at.lastTried - 1 })).toBe(true);
  });
});

describe('a budget left open', () => {
  async function opened() {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budget = createBudget(origin.tab());
    budget.open(BUDGET);
    await budget.sync();
    let v = desktopVersion();
    /** Desktop enters a transaction, as YNAB 4 publishes one. */
    const desktopEnters = (id: string) => {
      io.files.set(
        `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
        JSON.stringify({
          shortDeviceId: 'A',
          startVersion: `A-${v}`,
          endVersion: `A-${v + 1}`,
          items: [
            {
              entityType: 'transaction',
              entityId: id,
              entityVersion: `A-${v + 1}`,
              accountId: 'CHK',
              date: '2026-10-20',
              amount: -12,
              categoryId: GROCERIES,
              accepted: true,
            },
          ],
        }),
      );
      v += 1;
    };
    const has = (id: string) =>
      budget
        .view()
        .accounts.find((a) => a.id === 'CHK')!
        .transactions.some((t) => t.id === id);
    return { budget, origin, desktopEnters, has };
  }

  it('takes in what desktop did when the window comes back to the front', async () => {
    const { origin, desktopEnters, has } = await opened();
    desktopEnters('FROM-DESKTOP');
    origin.now += PULL_ON_RETURN_MS;
    origin.wake('visible');
    await vi.waitFor(() => expect(has('FROM-DESKTOP')).toBe(true));
  });

  it('does not sync again on a quick return to the window', async () => {
    const { origin, desktopEnters, has } = await opened();
    desktopEnters('FROM-DESKTOP');
    origin.now += PULL_ON_RETURN_MS - 1;
    origin.wake('visible');
    await new Promise((r) => setTimeout(r, 20));
    expect(has('FROM-DESKTOP')).toBe(false);
  });

  it('takes in what desktop did on the tick five minutes after its last sync, not before', async () => {
    const { origin, desktopEnters, has } = await opened();
    desktopEnters('FROM-DESKTOP');
    origin.now += PULL_EVERY_MS - 60_000;
    origin.wake('tick');
    await new Promise((r) => setTimeout(r, 20));
    expect(has('FROM-DESKTOP')).toBe(false);
    origin.now += 60_000;
    origin.wake('tick');
    await vi.waitFor(() => expect(has('FROM-DESKTOP')).toBe(true));
  });

  it('a tick offline leaves the budget as it was, with no problem raised', async () => {
    const { budget, origin, desktopEnters, has } = await opened();
    desktopEnters('FROM-DESKTOP');
    origin.online = false;
    origin.now += PULL_EVERY_MS;
    origin.wake('tick');
    await new Promise((r) => setTimeout(r, 20));
    expect(has('FROM-DESKTOP')).toBe(false);
    expect(budget.view().status).toMatchObject({ kind: 'ok', problem: null });
  });
});
