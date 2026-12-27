// @vitest-environment happy-dom
// Two things the browser gives the budget (src/adapters/browser/index.ts), tested for real: the IndexedDB copy of each budget,
// which lets the app show a budget before the folder answers, and the wake-up another tab's write sends, which must
// only wake the budget for its own keys and not for a screen's setting.
import '../support/dom';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { rawGet } from '../support/idb';
import type { Entity } from '../../src/engine/sync';

// The IndexedDB copy is opened when src/adapters/browser loads, so the fake database must exist before that.
const factory = new IDBFactory();
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
const { createBrowserEnv } = await import('../../src/adapters/browser');
const { env: browserEnv } = createBrowserEnv();

const ACCOUNT: Entity = { entityType: 'account', entityId: 'A1', accountName: 'Checking' };
const PATH = '/YNAB/Home~11111111.ynab4';

describe('the IndexedDB copy of each budget', () => {
  it('gives back the entities saved for a budget', async () => {
    await browserEnv.snapshot.save(PATH, [ACCOUNT]);
    expect(await browserEnv.snapshot.load(PATH)).toEqual([ACCOUNT]);
  });

  it('gives nothing for a budget nothing was saved for', async () => {
    expect(await browserEnv.snapshot.load('/YNAB/Elsewhere~22222222.ynab4')).toBeNull();
  });

  it('stores each budget under its path in the budgets store of the dollar-duty database', async () => {
    await browserEnv.snapshot.save(PATH, [ACCOUNT]);
    expect(await rawGet(factory, 'dollar-duty', 'budgets', PATH)).toEqual([ACCOUNT]);
  });

  it('keeps nothing, and does not throw, when the database cannot be opened', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('denied');
      },
    });
    try {
      const { env } = createBrowserEnv();
      await expect(env.snapshot.save(PATH, [ACCOUNT])).resolves.toBeUndefined();
      await expect(env.snapshot.load(PATH)).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the wake-up from another tab', () => {
  /** A storage event as another tab's write sends it to this one. */
  const written = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key }));

  it('passes on each change of this app’s keys by its name, and nothing of another app’s; the budget keeps its own', () => {
    const changed = vi.fn();
    browserEnv.journal.onOtherTab(changed);

    written('dollar-duty.open');
    written(`dollar-duty.phone:${PATH}`);
    written('dollar-duty.settings');
    written('other.open');
    expect(changed.mock.calls).toEqual([['open'], [`phone:${PATH}`], ['settings']]);
  });
});
