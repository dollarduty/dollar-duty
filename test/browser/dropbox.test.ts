// @vitest-environment happy-dom
// Dropbox as the budget folder (src/adapters/browser/dropbox.ts). A request Dropbox never answers must fail by itself: the sync
// holds the one lock every tab waits for (no timeout there by design, docs/sync/05-single-writer.md L4), so a request
// left hanging would stop every sync until the app is reloaded. It must be cancelled, not only given up on, so a
// late answer can't write once another sync has started.
import '../support/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { signOut } from '../../src/adapters/browser';
import { dropboxFolder, idbKept, type KeptStore } from '../../src/adapters/browser/dropbox';
import { rawGet } from '../support/idb';

const TOKEN = {
  accessToken: 'token',
  refreshToken: 'refresh',
  expiresAt: Date.now() + 3_600_000,
  appKey: 'key',
  accountId: 'dbid:test',
};

/** A fetch that never answers, and says when a request was cancelled. */
function silent() {
  const cancelled: string[] = [];
  const fetch = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          cancelled.push(url);
          reject(new DOMException('aborted', 'AbortError'));
        });
      }),
  );
  return { fetch: fetch as unknown as typeof globalThis.fetch, cancelled };
}

beforeEach(() => {
  localStorage.setItem('dollar-duty.dropbox.token', JSON.stringify(TOKEN));
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('downloads', () => {
  /** A Dropbox with one folder whose files have the revisions given; counts downloads. */
  function dropbox(revs: Record<string, string>, store?: KeptStore) {
    const downloads: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/files/list_folder')) {
        const entries = Object.entries(revs).map(([name, rev]) => ({
          '.tag': 'file',
          name,
          path_display: `/YNAB/b.ynab4/data/X/${name}`,
          rev,
          server_modified: '2026-10-18T00:00:00Z',
        }));
        return new Response(JSON.stringify({ entries, cursor: 'c', has_more: false }), { status: 200 });
      }
      const path = JSON.parse(new Headers(init?.headers).get('Dropbox-API-Arg')!).path as string;
      downloads.push(path);
      return new Response(`${path}@${revs[path.split('/').pop()!] ?? '?'}`, { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { io: dropboxFolder({ fetch, store }), downloads, revs };
  }
  const FULL = '/YNAB/b.ynab4/data/X/Budget.yfull';

  it('downloads a file once per revision Dropbox last listed for it', async () => {
    const d = dropbox({ 'Budget.yfull': 'r1' });
    await d.io.list('/YNAB/b.ynab4/data/X');
    expect(await d.io.read(FULL)).toBe(`${FULL}@r1`);
    expect(await d.io.read(FULL)).toBe(`${FULL}@r1`);
    expect(d.downloads).toHaveLength(1);
    d.revs['Budget.yfull'] = 'r2';
    await d.io.list('/YNAB/b.ynab4/data/X');
    expect(await d.io.read(FULL)).toBe(`${FULL}@r2`);
    expect(d.downloads).toHaveLength(2);
  });

  it('always downloads a file it has not seen listed', async () => {
    const d = dropbox({ 'Budget.yfull': 'r1' });
    await d.io.read(FULL);
    await d.io.read(FULL);
    expect(d.downloads).toHaveLength(2);
  });
});

/** A store that keeps files in a map, standing in for IndexedDB; `broken` makes every call fail. */
function memoryStore(broken = false) {
  const rows = new Map<string, { rev: string; text: string }>();
  const id = (a: string, p: string) => `${a}\n${p}`;
  const ok = async <T>(v: () => T) => {
    if (broken) throw new Error('storage is gone');
    return v();
  };
  const store: KeptStore = {
    get: (a, p) => ok(() => rows.get(id(a, p)) ?? null),
    put: (a, p, f) => ok(() => void rows.set(id(a, p), f)),
    paths: (a) => ok(() => [...rows.keys()].filter((k) => k.startsWith(`${a}\n`)).map((k) => k.slice(a.length + 1))),
    drop: (a, ps) =>
      ok(() => {
        for (const p of ps) rows.delete(id(a, p));
      }),
    trim: () => ok(() => undefined),
    clear: () => ok(() => void rows.clear()),
  };
  return { store, rows };
}

describe('downloads kept between launches', () => {
  const DIR = '/YNAB/b.ynab4/data/X';
  const FULL = `${DIR}/Budget.yfull`;
  function dropbox(revs: Record<string, string>, store: KeptStore) {
    const downloads: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/files/list_folder')) {
        const entries = Object.entries(revs).map(([name, rev]) => ({
          '.tag': 'file',
          name,
          path_display: `${DIR}/${name}`,
          rev,
        }));
        return new Response(JSON.stringify({ entries, cursor: 'c', has_more: false }), { status: 200 });
      }
      const path = JSON.parse(new Headers(init?.headers).get('Dropbox-API-Arg')!).path as string;
      downloads.push(path);
      return new Response(`${path}@${revs[path.split('/').pop()!]}`, { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { io: dropboxFolder({ fetch, store }), downloads, revs };
  }
  /** Reads Budget.yfull the way a sync does: list its folder, then read. */
  const sync = async (d: ReturnType<typeof dropbox>) => {
    await d.io.list(DIR);
    return d.io.read(FULL);
  };

  it('a relaunch downloads nothing whose revision is unchanged', async () => {
    const { store } = memoryStore();
    const first = dropbox({ 'Budget.yfull': 'r1' }, store);
    await sync(first);
    const second = dropbox({ 'Budget.yfull': 'r1' }, store);
    expect(await sync(second)).toBe(`${FULL}@r1`);
    expect(second.downloads).toEqual([]);
  });

  it('downloads a file again whose revision changed', async () => {
    const { store } = memoryStore();
    await sync(dropbox({ 'Budget.yfull': 'r1' }, store));
    const second = dropbox({ 'Budget.yfull': 'r2' }, store);
    expect(await sync(second)).toBe(`${FULL}@r2`);
    expect(second.downloads).toEqual([FULL]);
  });

  it('forgets files no longer in the folder', async () => {
    const { store, rows } = memoryStore();
    const first = dropbox({ 'Budget.yfull': 'r1', 'old.ydiff': 'd1' }, store);
    await first.io.list(DIR);
    await first.io.read(`${DIR}/old.ydiff`);
    await first.io.read(FULL);
    expect(rows.size).toBe(2);
    delete first.revs['old.ydiff'];
    await first.io.list(DIR);
    expect([...rows.keys()].map((k) => k.split('\n')[1])).toEqual([FULL.toLowerCase()]);
  });

  it('is emptied by signing out', async () => {
    const { store, rows } = memoryStore();
    const first = dropbox({ 'Budget.yfull': 'r1' }, store);
    await sync(first);
    expect(rows.size).toBe(1);
    // Signing out tells Dropbox to revoke the token; that request is part of the test, so answer it and wait for it.
    const revoked = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', revoked);
    try {
      signOut();
      await vi.waitFor(() => expect(rows.size).toBe(0));
      expect(revoked).toHaveBeenCalledOnce();
      await revoked.mock.results[0]!.value;
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('downloads when the storage fails', async () => {
    const { store } = memoryStore(true);
    const first = dropbox({ 'Budget.yfull': 'r1' }, store);
    expect(await sync(first)).toBe(`${FULL}@r1`);
    const second = dropbox({ 'Budget.yfull': 'r1' }, store);
    expect(await sync(second)).toBe(`${FULL}@r1`);
    expect(second.downloads).toEqual([FULL]);
  });
});

describe('files this device just uploaded', () => {
  const DIR = '/YNAB/b.ynab4/data/X';
  const FILE = `${DIR}/targets.json`;
  /** A Dropbox with files on its side, whose uploads answer with the new revision, as Dropbox does; counts downloads. */
  function server(initial: Record<string, string> = {}, store?: KeptStore) {
    let rev = 0;
    const files = new Map<string, { text: string; rev: string }>();
    for (const [name, text] of Object.entries(initial)) files.set(name, { text, rev: `r${++rev}` });
    const downloads: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/files/list_folder')) {
        const entries = [...files.entries()].map(([name, f]) => ({
          '.tag': 'file',
          name,
          path_display: `${DIR}/${name}`,
          rev: f.rev,
        }));
        return new Response(JSON.stringify({ entries, cursor: 'c', has_more: false }), { status: 200 });
      }
      const arg = JSON.parse(new Headers(init?.headers).get('Dropbox-API-Arg')!) as { path: string };
      const name = arg.path.split('/').pop()!;
      if (url.endsWith('/files/download')) {
        downloads.push(arg.path);
        const f = files.get(name);
        if (!f) return new Response('{"error_summary":"path/not_found/"}', { status: 409 });
        return new Response(f.text, {
          status: 200,
          headers: { 'Dropbox-API-Result': JSON.stringify({ rev: f.rev }) },
        });
      }
      if (url.endsWith('/files/upload')) {
        const next = `r${++rev}`;
        files.set(name, { text: new TextDecoder().decode(init?.body as Uint8Array), rev: next });
        return new Response(JSON.stringify({ rev: next }), { status: 200 });
      }
      return new Response('unexpected request', { status: 400 });
    }) as unknown as typeof globalThis.fetch;
    return { io: dropboxFolder({ fetch, store }), downloads };
  }

  it('reads back a file it wrote without downloading it again', async () => {
    const d = server({ 'targets.json': 'old' });
    await d.io.list(DIR);
    expect(await d.io.read(FILE)).toBe('old');
    await d.io.write(FILE, 'new');
    await d.io.list(DIR);
    expect(await d.io.read(FILE)).toBe('new');
    expect(d.downloads).toEqual([FILE]);
  });

  it('reads back a file it created without downloading it again', async () => {
    const d = server();
    await d.io.create(FILE, 'fresh');
    await d.io.list(DIR);
    expect(await d.io.read(FILE)).toBe('fresh');
    expect(d.downloads).toEqual([]);
  });
});

describe('the IndexedDB store', () => {
  const A = 'key:one';
  const B = 'key:two';
  const fresh = () => idbKept(new IDBFactory());
  // fake-indexeddb runs on timers, so the file's fake ones are off here.
  beforeEach(() => {
    vi.useRealTimers();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('returns what was put, per account and path', async () => {
    const s = fresh();
    await s.put(A, '/x/a', { rev: 'r1', text: 'one' });
    expect(await s.get(A, '/x/a')).toEqual({ rev: 'r1', text: 'one' });
    expect(await s.get(B, '/x/a')).toBeNull();
    expect(await s.get(A, '/x/b')).toBeNull();
  });

  it('survives a reopen of the same database', async () => {
    const factory = new IDBFactory();
    await idbKept(factory).put(A, '/x/a', { rev: 'r1', text: 'one' });
    expect(await idbKept(factory).get(A, '/x/a')).toEqual({ rev: 'r1', text: 'one' });
  });

  it('lists and drops paths of one account only', async () => {
    const s = fresh();
    await s.put(A, '/x/a', { rev: '1', text: 'a' });
    await s.put(A, '/x/b', { rev: '1', text: 'b' });
    await s.put(B, '/x/c', { rev: '1', text: 'c' });
    expect((await s.paths(A)).sort()).toEqual(['/x/a', '/x/b']);
    await s.drop(A, ['/x/a']);
    expect(await s.paths(A)).toEqual(['/x/b']);
    expect(await s.paths(B)).toEqual(['/x/c']);
  });

  it('trims the oldest files until the text fits', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1000);
    const s = fresh();
    await s.put(A, '/old', { rev: '1', text: 'aaaa' });
    vi.setSystemTime(2000);
    await s.put(A, '/new', { rev: '1', text: 'bbbb' });
    await s.trim(A, 5);
    expect(await s.paths(A)).toEqual(['/new']);
  });

  it('clears every account', async () => {
    const s = fresh();
    await s.put(A, '/x', { rev: '1', text: 'a' });
    await s.put(B, '/x', { rev: '1', text: 'b' });
    await s.clear();
    expect(await s.paths(A)).toEqual([]);
    expect(await s.paths(B)).toEqual([]);
  });

  it('keeps nothing where there is no IndexedDB', async () => {
    const s = idbKept(undefined);
    await s.put(A, '/x', { rev: '1', text: 'a' });
    expect(await s.get(A, '/x')).toBeNull();
    expect(await s.paths(A)).toEqual([]);
  });

  it('stores each row in the files store of the dollar-duty-dropbox database, keyed by account and path', async () => {
    const factory = new IDBFactory();
    await idbKept(factory).put(A, '/x/a', { rev: 'r1', text: 'one' });
    expect(await rawGet(factory, 'dollar-duty-dropbox', 'files', `${A}\n/x/a`)).toEqual({
      rev: 'r1',
      text: 'one',
      at: expect.any(Number),
    });
  });

  it('keeps nothing, and does not throw, when the database cannot be opened', async () => {
    const s = idbKept({
      open: () => {
        throw new Error('denied');
      },
    } as unknown as IDBFactory);
    await expect(s.put(A, '/x', { rev: '1', text: 'a' })).resolves.toBeUndefined();
    expect(await s.get(A, '/x')).toBeNull();
  });

  it('keeps nothing when the open fails with an error event', async () => {
    const s = idbKept({
      open: () => {
        const req = {} as IDBOpenDBRequest;
        queueMicrotask(() => req.onerror?.(new Event('error')));
        return req;
      },
    } as unknown as IDBFactory);
    expect(await s.get(A, '/x')).toBeNull();
  });

  it('keeps nothing when the open is blocked', async () => {
    const s = idbKept({
      open: () => {
        const req = {} as IDBOpenDBRequest;
        queueMicrotask(() => req.onblocked?.({} as IDBVersionChangeEvent));
        return req;
      },
    } as unknown as IDBFactory);
    expect(await s.get(A, '/x')).toBeNull();
  });
});

describe('a request Dropbox never answers', () => {
  for (const [what, call] of [
    ['a download', (io: ReturnType<typeof dropboxFolder>) => io.read('/YNAB/b.ynab4/Budget.ymeta')],
    ['an upload', (io: ReturnType<typeof dropboxFolder>) => io.create('/YNAB/b.ynab4/data/X/A-1_B-1.ydiff', '{}')],
    ['a listing', (io: ReturnType<typeof dropboxFolder>) => io.list('/YNAB/b.ynab4')],
  ] as const) {
    it(`${what} is cancelled and fails after the time it is given`, async () => {
      const net = silent();
      const io = dropboxFolder({ fetch: net.fetch, timeoutMs: 30_000 });
      const result = call(io).then(
        () => 'answered',
        (e: Error) => e.message,
      );
      await vi.advanceTimersByTimeAsync(29_000);
      expect(net.cancelled).toEqual([]);
      await vi.advanceTimersByTimeAsync(1_001);
      expect(await result).toMatch(/Dropbox didn’t answer in time/);
      expect(net.cancelled).toHaveLength(1);
    });
  }

  it('a large download that keeps arriving, however slowly, is not cut off; one that stalls is', async () => {
    const trickle = (chunks: number, stallAfter: number | null) =>
      (async (_url: string, init?: RequestInit) => {
        let sent = 0;
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (sent === stallAfter) {
              await new Promise((_, reject) =>
                init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
              );
            }
            await new Promise((r) => setTimeout(r, 10_000));
            if (sent++ === chunks) return controller.close();
            controller.enqueue(new TextEncoder().encode('x'));
          },
        });
        return new Response(body, { status: 200 });
      }) as unknown as typeof globalThis.fetch;
    const slow = dropboxFolder({ fetch: trickle(9, null), timeoutMs: 30_000 }).read(
      '/YNAB/b.ynab4/data/X/Budget.yfull',
    );
    await vi.advanceTimersByTimeAsync(100_000);
    expect(await slow).toBe('xxxxxxxxx');
    const stalled = dropboxFolder({ fetch: trickle(9, 3), timeoutMs: 30_000 })
      .read('/YNAB/b.ynab4/data/X/Budget.yfull')
      .catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(await stalled).toMatch(/Dropbox didn’t answer in time/);
  });
});

describe('Dropbox asking to slow down', () => {
  /** A fetch answering with each of `statuses` in turn (then 200); counts requests and keeps their URLs. */
  function throttled(statuses: number[], retryAfter?: string) {
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(url);
      const status = statuses[urls.length - 1] ?? 200;
      const headers = retryAfter && status !== 200 ? { 'Retry-After': retryAfter } : undefined;
      if (url.endsWith('/files/list_folder'))
        return new Response(JSON.stringify({ entries: [], cursor: 'c', has_more: false }), { status, headers });
      return new Response(status === 200 ? 'ok' : 'busy', { status, headers });
    }) as unknown as typeof globalThis.fetch;
    return { io: dropboxFolder({ fetch }), urls };
  }
  const FILE = '/YNAB/b.ynab4/Budget.ymeta';

  it('waits the Retry-After it is given, then sends the download again', async () => {
    const d = throttled([429], '5');
    let text = '';
    void d.io.read(FILE).then((t) => (text = t));
    await vi.advanceTimersByTimeAsync(4_900);
    expect(d.urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(d.urls).toHaveLength(2);
    expect(text).toBe('ok');
  });

  it('backs off 1, 2, 4 seconds without a Retry-After, for a 503 as for a 429', async () => {
    const d = throttled([503, 429, 503]);
    const done = d.io.write(FILE, '{}');
    await vi.advanceTimersByTimeAsync(999);
    expect(d.urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(d.urls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(d.urls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(4_000);
    await done;
    expect(d.urls).toHaveLength(4);
  });

  it('retries a listing', async () => {
    const d = throttled([429], '1');
    const listing = d.io.list('/YNAB');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await listing).toEqual([]);
    expect(d.urls).toHaveLength(2);
  });

  it('gives up after a few tries and says Dropbox is busy', async () => {
    const d = throttled([429, 429, 429, 429, 429], '1');
    const result = d.io.read(FILE).then(
      () => 'read',
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toMatch(/Dropbox didn’t respond \(429\)/);
    expect(d.urls).toHaveLength(4);
  });

  it('never waits longer than half a minute, however long Dropbox asks', async () => {
    const d = throttled([429], '3600');
    void d.io.read(FILE).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(30_001);
    expect(d.urls).toHaveLength(2);
  });

  it('does not send a create again: a refused one fails at once', async () => {
    const d = throttled([429], '1');
    const result = d.io.create('/YNAB/b.ynab4/data/X/A-1_B-1.ydiff', '{}').then(
      () => 'created',
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toMatch(/\(429\)/);
    expect(d.urls).toHaveLength(1);
  });

  it('lets a create conflict through', async () => {
    const d = throttled([409]);
    const result = d.io.create('/YNAB/b.ynab4/data/X/A-1_B-1.ydiff', '{}').then(
      () => 'created',
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toMatch(/\(409\)/);
    expect(d.urls).toHaveLength(1);
  });
});

describe('an expired token with downloads in flight', () => {
  const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
  const FILE = '/YNAB/b.ynab4/data/X/Budget.yfull';
  const CALLERS = 8;

  /** The refresh endpoint is reached through globalThis.fetch; downloads go through the fetch given to the folder. */
  function expired(refresh: (n: number) => Response | Promise<Response>) {
    localStorage.setItem(
      'dollar-duty.dropbox.token',
      JSON.stringify({ ...TOKEN, accessToken: 'old', expiresAt: Date.now() - 1_000 }),
    );
    const refreshes: number[] = [];
    const bearers: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        expect(url).toBe(TOKEN_URL);
        refreshes.push(refreshes.length + 1);
        const answer = refresh(refreshes.length);
        return Promise.race([
          answer,
          new Promise<Response>((_, reject) =>
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
          ),
        ]);
      }),
    );
    const download = (async (_url: string, init?: RequestInit) => {
      bearers.push(new Headers(init?.headers).get('Authorization')!);
      return new Response('text', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const io = dropboxFolder({ fetch: download });
    const readAll = () => Promise.allSettled(Array.from({ length: CALLERS }, () => io.read(FILE)));
    return { refreshes, bearers, readAll, io };
  }
  const fresh = (n: number) =>
    new Response(JSON.stringify({ access_token: `new${n}`, expires_in: 14_400 }), { status: 200 });

  afterEach(() => vi.unstubAllGlobals());

  it('sends one refresh for all the callers, and each uses the new token', async () => {
    const d = expired(fresh);
    const results = await d.readAll();
    expect(d.refreshes).toHaveLength(1);
    expect(results.map((r) => r.status)).toEqual(Array(CALLERS).fill('fulfilled'));
    expect(d.bearers).toEqual(Array(CALLERS).fill('Bearer new1'));
  });

  it('a token refreshed once is not refreshed again', async () => {
    const d = expired(fresh);
    await d.readAll();
    await d.readAll();
    expect(d.refreshes).toHaveLength(1);
  });

  it('a refresh that fails fails every caller with the reason, and the next call refreshes again', async () => {
    const d = expired((n) => (n === 1 ? new Response('busy', { status: 500 }) : fresh(n)));
    const failed = await d.readAll();
    expect(d.refreshes).toHaveLength(1);
    expect(failed.map((r) => r.status)).toEqual(Array(CALLERS).fill('rejected'));
    for (const r of failed) expect((r as PromiseRejectedResult).reason.message).toMatch(/Dropbox session expired/);
    expect(d.bearers).toEqual([]);

    await d.io.read(FILE);
    expect(d.refreshes).toHaveLength(2);
    expect(d.bearers).toEqual(['Bearer new2']);
  });

  it('a refresh Dropbox refuses signs everyone out once, and every caller hears it', async () => {
    const d = expired(() => new Response('invalid_grant', { status: 400 }));
    const failed = await d.readAll();
    expect(d.refreshes).toHaveLength(1);
    expect(failed.map((r) => r.status)).toEqual(Array(CALLERS).fill('rejected'));
    expect(localStorage.getItem('dollar-duty.dropbox.token')).toBeNull();
    await expect(d.io.read(FILE)).rejects.toThrow(/Not signed in/);
    expect(d.refreshes).toHaveLength(1);
  });

  it('a refresh that never answers fails every caller together, and the next call refreshes again', async () => {
    const d = expired((n) => (n === 1 ? new Promise<Response>(() => {}) : fresh(n)));
    const all = d.readAll();
    await vi.advanceTimersByTimeAsync(60_000);
    const failed = await all;
    expect(d.refreshes).toHaveLength(1);
    expect(failed.map((r) => r.status)).toEqual(Array(CALLERS).fill('rejected'));
    for (const r of failed) expect((r as PromiseRejectedResult).reason.message).toMatch(/didn’t answer in time/);
    await d.io.read(FILE);
    expect(d.refreshes).toHaveLength(2);
  });
});

describe('why a request failed', () => {
  /** A Dropbox that answers every request with `status` and `body`, or rejects like Safari when `status` is null. */
  function failing(status: number | null, body = '') {
    const fetch = (async () => {
      if (status === null) throw new TypeError('Load failed');
      return new Response(body, { status });
    }) as unknown as typeof globalThis.fetch;
    return dropboxFolder({ fetch });
  }
  const summary = (s: string) => JSON.stringify({ error_summary: s, error: { '.tag': s.split('/')[0] } });
  const kindOf = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: { kind?: string }) => e.kind ?? 'none',
    );

  it('says the token was refused, the file is there, Dropbox is full, or the connection dropped', async () => {
    expect(await kindOf(failing(409, summary('path/conflict/file/..')).create('/YNAB/f', 'x'))).toBe('conflict');
    expect(await kindOf(failing(409, summary('path/insufficient_space/..')).write('/YNAB/f', 'x'))).toBe('no-space');
    expect(await kindOf(failing(null).create('/YNAB/f', 'x'))).toBe('transport');
    // Last: a refused token signs this device out (Session.accessEnded), so nothing after it would be signed in.
    expect(await kindOf(failing(401, summary('expired_access_token/..')).read('/YNAB/f'))).toBe('signed-out');
  });

  it("keeps Dropbox's error_summary for any other refusal, and a missing folder still lists as empty", async () => {
    const other = await failing(409, summary('path/malformed_path/..'))
      .read('/YNAB/f')
      .catch((e: Error) => e.message);
    expect(other).toMatch(/path\/malformed_path/);
    expect(await failing(409, summary('path/not_found/..')).list('/YNAB/gone')).toEqual([]);
  });
});

describe('a dropped connection', () => {
  /** A Dropbox whose first `drops` requests reject like Safari; counts requests by endpoint. */
  function dropping(drops: number) {
    const calls: string[] = [];
    const fetch = (async (url: string) => {
      calls.push(url.split('/2/')[1]);
      if (calls.length <= drops) throw new TypeError('Load failed');
      if (url.endsWith('/files/list_folder'))
        return new Response(JSON.stringify({ entries: [], cursor: 'c', has_more: false }), { status: 200 });
      return new Response('text', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { io: dropboxFolder({ fetch }), calls };
  }

  it('is tried once more on a read or a listing', async () => {
    const d = dropping(1);
    expect(await d.io.read('/YNAB/f')).toBe('text');
    const l = dropping(1);
    expect(await l.io.list('/YNAB')).toEqual([]);
    expect([d.calls.length, l.calls.length]).toEqual([2, 2]);
  });

  it('is never tried again on an upload, which may have landed', async () => {
    for (const op of ['write', 'create'] as const) {
      const d = dropping(1);
      await expect(d.io[op]('/YNAB/f', 'x')).rejects.toMatchObject({ kind: 'transport' });
      expect(d.calls).toEqual(['files/upload']);
    }
  });
});
