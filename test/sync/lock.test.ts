// The cross-tab sync lock (docs/sync/05-single-writer.md, L1–L6), against a fake Web Locks API.
import { describe, expect, it, vi } from 'vitest';
import { grantingLocks, withSyncLock } from '../../src/engine/sync';
import { FakeLocks } from '../support/fake-locks';

const NAME = 'dollar-duty-sync';
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('the sync lock', () => {
  it('runs the sync and returns its result when no other tab holds the lock', async () => {
    const locks = new FakeLocks();
    const waited: string[] = [];
    const result = await withSyncLock(NAME, async () => 42, {
      locks: locks.tab(),
      onWaiting: () => waited.push('waiting'),
    });
    expect(result).toBe(42);
    expect(waited).toEqual([]);
    expect(locks.held(NAME)).toBeUndefined();
  });

  it('waits its turn and says so (L3)', async () => {
    const locks = new FakeLocks();
    const order: string[] = [];
    const first = deferred();
    const a = withSyncLock(
      NAME,
      async () => {
        order.push('a starts');
        await first.promise;
        order.push('a ends');
      },
      { locks: locks.tab() },
    );
    await tick();
    const b = withSyncLock(NAME, async () => void order.push('b runs'), {
      locks: locks.tab(),
      onWaiting: () => order.push('b waiting'),
    });
    await tick();
    expect(order).toEqual(['a starts', 'b waiting']);
    first.resolve();
    await Promise.all([a, b]);
    expect(order).toEqual(['a starts', 'b waiting', 'a ends', 'b runs']);
  });

  it('releases the lock when the sync fails (L6)', async () => {
    const locks = new FakeLocks();
    const tab = locks.tab();
    await expect(
      withSyncLock(NAME, async () => Promise.reject(new Error('network lost')), { locks: tab }),
    ).rejects.toThrow('network lost');
    expect(locks.held(NAME)).toBeUndefined();
    await expect(withSyncLock(NAME, async () => 'next', { locks: locks.tab() })).resolves.toBe('next');
  });

  it('never runs while a frozen tab holds the lock, and runs once that tab is closed (L4)', async () => {
    const locks = new FakeLocks();
    const frozen = locks.tab();
    void withSyncLock(NAME, () => new Promise(() => {}), { locks: frozen });
    await tick();
    let ran = false;
    const b = withSyncLock(
      NAME,
      async () => {
        ran = true;
      },
      { locks: locks.tab() },
    );
    await tick();
    expect(ran).toBe(false);
    frozen.close();
    await b;
    expect(ran).toBe(true);
  });

  it('refuses without the Web Locks API, and never runs the sync (L2)', async () => {
    let ran = false;
    await expect(
      withSyncLock(
        NAME,
        async () => {
          ran = true;
        },
        { locks: undefined },
      ),
    ).rejects.toThrow(/can't sync safely: it has no Web Locks/);
    expect(ran).toBe(false);
  });

  it("uses only the locks it is given, never the platform's (the engine reads no globals)", async () => {
    vi.stubGlobal('navigator', { locks: grantingLocks() });
    try {
      let ran = false;
      await expect(
        withSyncLock(NAME, async () => {
          ran = true;
        }),
      ).rejects.toThrow(/can't sync safely: it has no Web Locks/);
      expect(ran).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the granting lock the demo uses', () => {
  it('runs the sync and returns its result, as withSyncLock expects, even when asked not to wait', async () => {
    const waited: string[] = [];
    const result = await withSyncLock(NAME, async () => 'done', {
      locks: grantingLocks(),
      onWaiting: () => waited.push('waiting'),
    });
    expect(result).toBe('done');
    expect(waited).toEqual([]);
  });

  it('grants a request made without options too', async () => {
    const locks = grantingLocks();
    await expect(locks.request(NAME, async (lock) => (lock ? 7 : 0))).resolves.toBe(7);
  });
});
