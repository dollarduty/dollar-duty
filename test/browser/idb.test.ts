// The IndexedDB helper (src/adapters/browser/idb.ts): each database's version and stores in one table, and an upgrade
// that adds a store keeps what the earlier version stored.
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASES, idbStore } from '../../src/adapters/browser/idb';

const get = (key: string) => (s: IDBObjectStore) => s.get(key);
const put = (key: string, value: unknown) => (s: IDBObjectStore) => s.put(value, key);

describe('the IndexedDB helper', () => {
  // fake-indexeddb runs on timers.
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.unstubAllGlobals());

  it('upgrades a database an earlier version made, keeping its data and adding the new store', async () => {
    const factory = new IDBFactory();
    const v1 = { name: 'test', version: 1, stores: ['budgets'] };
    await idbStore(() => factory, v1, 'budgets')('readwrite', put('/YNAB/A', 'kept'));

    const v2 = { name: 'test', version: 2, stores: ['budgets', 'notes'] };
    expect(await idbStore(() => factory, v2, 'budgets')('readonly', get('/YNAB/A'))).toBe('kept');
    await idbStore(() => factory, v2, 'notes')('readwrite', put('n', 'new'));
    expect(await idbStore(() => factory, v2, 'notes')('readonly', get('n'))).toBe('new');
  });

  it('lets an open tab give way to an upgrade, instead of blocking it', async () => {
    const factory = new IDBFactory();
    const older = idbStore(() => factory, { name: 'test', version: 1, stores: ['budgets'] }, 'budgets');
    await older('readwrite', put('/YNAB/A', 'kept'));
    const newer = idbStore(() => factory, { name: 'test', version: 2, stores: ['budgets', 'notes'] }, 'notes', {
      resolveWhenBlocked: true,
    });
    await newer('readwrite', put('n', 'new'));
    expect(await newer('readonly', get('n'))).toBe('new');
  });

  it('names every database the app opens, each with its own stores', () => {
    expect(DATABASES.budgets).toMatchObject({ name: 'dollar-duty', stores: ['budgets'] });
    expect(DATABASES.dropbox).toMatchObject({ name: 'dollar-duty-dropbox', stores: ['files'] });
  });
});
