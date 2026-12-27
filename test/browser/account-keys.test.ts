// @vitest-environment happy-dom
// IndexedDB keys carry the Dropbox account id, never the refresh token. A credential must not be copied into
// a store. What an older version kept under the token-derived key is moved over, and never lost: the old key goes only
// once the new one is confirmed, and while the account id is unknown (offline, first launch after upgrade) the old key
// is the one in use.
import '../support/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

import { completeSignIn, dropboxFolder, idbKept, type KeptStore } from '../../src/adapters/browser/dropbox';

const TOKEN_KEY = 'dollar-duty.dropbox.token';
const REFRESH = 'secret-refresh-token';
const OLD = `key:${REFRESH}`;
const ACCOUNT = 'dbid:AAH4f99T0taONIb';
const DIR = '/YNAB/b.ynab4/data/X';
const FULL = `${DIR}/Budget.yfull`;
const base = { accessToken: 'token', refreshToken: REFRESH, expiresAt: Date.now() + 3_600_000, appKey: 'key' };

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

/** How the lookup of the account id (users/get_current_account) ends. */
type Lookup = 'ok' | 'offline' | 'refused' | 'no-id';

/** A Dropbox with Budget.yfull at revision r1, whose account lookup ends as given; counts downloads. */
function dropbox(lookup: Lookup, store: KeptStore) {
  const downloads: string[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/users/get_current_account')) {
      if (lookup === 'offline') throw new TypeError('Failed to fetch');
      if (lookup === 'refused') return new Response('busy', { status: 500 });
      return new Response(
        JSON.stringify(lookup === 'ok' ? { email: 'a@b.c', account_id: ACCOUNT } : { email: 'a@b.c' }),
        { status: 200 },
      );
    }
    if (url.endsWith('/files/list_folder')) {
      const entries = [{ '.tag': 'file', name: 'Budget.yfull', path_display: FULL, rev: 'r1' }];
      return new Response(JSON.stringify({ entries, cursor: 'c', has_more: false }), { status: 200 });
    }
    downloads.push(JSON.parse(new Headers(init?.headers).get('Dropbox-API-Arg')!).path);
    return new Response('downloaded', { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { io: dropboxFolder({ fetch, store }), downloads };
}

/** Reads Budget.yfull the way a sync does: list its folder, then read. */
async function sync(io: ReturnType<typeof dropbox>['io']) {
  await io.list(DIR);
  return io.read(FULL);
}

/** Every key in the database, as IndexedDB holds it. */
async function rawKeys(factory: IDBFactory): Promise<string[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open('dollar-duty-dropbox', 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return new Promise((resolve, reject) => {
    const req = db.transaction('files', 'readonly').objectStore('files').getAllKeys();
    req.onsuccess = () => resolve(req.result.map(String));
    req.onerror = () => reject(req.error);
  });
}

const tokenOnDisk = () => JSON.parse(localStorage.getItem(TOKEN_KEY)!);

describe('keys by account id', () => {
  it('a sign-in keeps the account id Dropbox answers with', async () => {
    sessionStorage.setItem('dollar-duty.dropbox.verifier', JSON.stringify({ verifier: 'v', appKey: 'key' }));
    history.replaceState(null, '', '/?code=abc');
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({ access_token: 'a', refresh_token: REFRESH, expires_in: 14400, account_id: ACCOUNT }),
          { status: 200 },
        ),
    );
    expect(await completeSignIn()).toBe(true);
    expect(tokenOnDisk().accountId).toBe(ACCOUNT);
  });

  it('once the account id is known, no key written contains the refresh token', async () => {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ ...base, accountId: ACCOUNT }));
    const factory = new IDBFactory();
    await sync(dropbox('offline', idbKept(factory)).io);
    const keys = await rawKeys(factory);
    expect(keys).toEqual([`${ACCOUNT}\n${FULL.toLowerCase()}`]);
    expect(keys.join()).not.toContain(REFRESH);
  });

  it('an old token learns its account id once online, and keeps it', async () => {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
    const factory = new IDBFactory();
    await sync(dropbox('ok', idbKept(factory)).io);
    expect(tokenOnDisk().accountId).toBe(ACCOUNT);
    expect((await rawKeys(factory)).join()).not.toContain(REFRESH);
  });

  it('data under the old key is read, moved to the new key, and the old key is dropped', async () => {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
    const factory = new IDBFactory();
    const store = idbKept(factory);
    await store.put(OLD, FULL.toLowerCase(), { rev: 'r1', text: 'from the old key' });
    const d = dropbox('ok', store);
    expect(await sync(d.io)).toBe('from the old key');
    expect(d.downloads).toEqual([]);
    expect(await store.get(ACCOUNT, FULL.toLowerCase())).toEqual({ rev: 'r1', text: 'from the old key' });
    expect(await rawKeys(factory)).toEqual([`${ACCOUNT}\n${FULL.toLowerCase()}`]);
  });
});

describe('a migration that cannot finish loses nothing', () => {
  /** A store whose writes to the new account fail the way `fail` says: by throwing, or by quietly keeping nothing. */
  function failingPuts(inner: KeptStore, fail: 'throw' | 'forget'): KeptStore {
    return {
      ...inner,
      async put(account, path, file) {
        if (account !== ACCOUNT) return inner.put(account, path, file);
        if (fail === 'throw') throw new Error('quota exceeded');
      },
    };
  }

  it.each(['throw', 'forget'] as const)(
    'rollback: a write to the new key that %ss leaves the old key intact',
    async (fail) => {
      localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
      const factory = new IDBFactory();
      const inner = idbKept(factory);
      await inner.put(OLD, FULL.toLowerCase(), { rev: 'r1', text: 'precious' });
      await sync(dropbox('ok', failingPuts(inner, fail)).io);
      expect(await inner.get(OLD, FULL.toLowerCase())).toEqual({ rev: 'r1', text: 'precious' });
      expect(await inner.get(ACCOUNT, FULL.toLowerCase())).toBeNull();
    },
  );

  it('a failed migration still serves the file', async () => {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
    const inner = idbKept(new IDBFactory());
    await inner.put(OLD, FULL.toLowerCase(), { rev: 'r1', text: 'precious' });
    expect(await sync(dropbox('ok', failingPuts(inner, 'throw')).io)).toBeTypeOf('string');
  });
});

describe('while the account id is unknown the old key stays in use', () => {
  it.each(['offline', 'refused', 'no-id'] as const)(
    'lookup %s: the old key is read and written, nothing moves',
    async (lookup) => {
      localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
      const factory = new IDBFactory();
      const store = idbKept(factory);
      await store.put(OLD, FULL.toLowerCase(), { rev: 'r1', text: 'from the old key' });
      const d = dropbox(lookup, store);
      expect(await sync(d.io)).toBe('from the old key');
      expect(d.downloads).toEqual([]);
      expect(tokenOnDisk().accountId).toBeUndefined();
      expect(await rawKeys(factory)).toEqual([`${OLD}\n${FULL.toLowerCase()}`]);
    },
  );

  it('offline, a download is kept under the old key, and found once the id is learnt', async () => {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(base));
    const factory = new IDBFactory();
    await sync(dropbox('offline', idbKept(factory)).io);
    expect(await rawKeys(factory)).toEqual([`${OLD}\n${FULL.toLowerCase()}`]);
    const later = dropbox('ok', idbKept(factory));
    expect(await sync(later.io)).toBe('downloaded');
    expect(later.downloads).toEqual([]);
    expect(await rawKeys(factory)).toEqual([`${ACCOUNT}\n${FULL.toLowerCase()}`]);
  });
});
