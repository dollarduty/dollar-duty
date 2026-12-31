// The self-hosted server's client (server/server.ts), for a build made to be served by it (config.ts SELF_HOST): the
// account is a password, and the budget folder is read and written through the server that served this page.
// The sign-in itself is a cookie scripts can't read; only that there is one is kept here.
import type { Account } from '../../engine/prefs/device';
import { type BrowseIO, type FolderEntry, StoreFailure } from '../../engine/sync/io';
import type { KeyValue } from '../../engine/kv';
import type { Fetch, KeptStore } from '../dropbox';

/** Kept while this device is signed in. index.html's first-paint script reads it too (build/first-paint.ts). */
export const SERVER_KEY = 'dollar-duty.server.signed-in';
const ENDED_KEY = 'dollar-duty.server.access-ended';
/** The one account name downloads are kept under: a server has one. */
const ACCOUNT = 'server';
/** How much of what was downloaded is kept, in characters. */
const KEEP = 50_000_000;
/** How long one request may take. A sync holds the lock every tab waits for meanwhile. */
const TIMEOUT = 60_000;

const KINDS: readonly string[] = ['signed-out', 'conflict', 'no-space', 'transport'];

export interface ServerClient {
  account: Omit<Account, 'forgetBrowser'>;
  folder: BrowseIO;
}

export function createServerClient(o: {
  keys: KeyValue;
  store: KeptStore;
  /** What to call the server: its address. */
  name: string;
  /** Opens the app afresh, signed in. */
  arrive: () => void;
  fetch?: Fetch;
  /** Where the server is; this page's own origin by default. */
  origin?: string;
}): ServerClient {
  const { keys, store } = o;
  const fetch: Fetch = o.fetch ?? ((input, init) => globalThis.fetch(input, init));

  /** One request, its answer read whole: a connection that drops part-way is a failure, never a short file. */
  async function post(
    op: string,
    query: Record<string, string> = {},
    body?: string | Uint8Array,
  ): Promise<{ res: Response; bytes: Uint8Array }> {
    try {
      const res = await fetch(`${o.origin ?? ''}/api/${op}?${new URLSearchParams(query)}`, {
        method: 'POST',
        headers: { 'X-Dollar-Duty': '1' },
        body: body as BodyInit | undefined,
        credentials: 'same-origin',
        signal: AbortSignal.timeout(TIMEOUT),
      });
      const bytes = new Uint8Array(await res.arrayBuffer());
      // The server marks its answers: a page some proxy puts in front, with its 200, must not pass for a write done.
      if (res.headers.get('X-Dollar-Duty') === null) throw new Error('not an answer from the server');
      return { res, bytes };
    } catch (e) {
      throw new StoreFailure('transport', String((e as Error)?.message ?? e));
    }
  }

  const said = (bytes: Uint8Array): { kind?: string; detail?: string; message?: string } => {
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) ?? {};
    } catch {
      return {};
    }
  };

  async function call(op: string, query: Record<string, string> = {}, body?: string | Uint8Array) {
    const answer = await post(op, query, body);
    if (answer.res.ok) return answer;
    const { kind, detail, message } = said(answer.bytes);
    if (kind === 'signed-out') {
      keys.removeItem(SERVER_KEY);
      keys.setItem(ENDED_KEY, '1');
    }
    throw new StoreFailure(
      kind && KINDS.includes(kind) ? (kind as StoreFailure['kind']) : 'transport',
      detail ?? message ?? String(answer.res.status),
    );
  }

  const json = async <T>(op: string, query: Record<string, string>): Promise<T> => {
    const { bytes } = await call(op, query);
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    } catch {
      throw new StoreFailure('transport', 'not an answer from the server');
    }
  };

  /** A file's bytes and their hash, or null when they are the ones `known` names. */
  async function download(path: string, known?: string) {
    const { res, bytes } = await call('read', known ? { path, rev: known } : { path });
    const rev = res.headers.get('X-Rev');
    if (!rev) throw new StoreFailure('transport', 'not an answer from the server');
    return res.status === 204 ? null : { rev, bytes };
  }

  const entries = async (path: string): Promise<FolderEntry[]> => {
    const found = await json<FolderEntry[]>('entries', { path });
    if (!Array.isArray(found)) throw new StoreFailure('transport', 'not an answer from the server');
    return found;
  };

  const folder: BrowseIO = {
    entries,
    list: async (path) => (await entries(path)).map((e) => e.name),
    async read(path) {
      const kept = await store.get(ACCOUNT, path).catch(() => null);
      const fresh = await download(path, kept?.rev);
      if (!fresh && kept) return kept.text;
      if (!fresh) throw new StoreFailure('transport', 'not an answer from the server');
      const text = new TextDecoder().decode(fresh.bytes);
      // What can't be kept is only downloaded again.
      void store
        .put(ACCOUNT, path, { rev: fresh.rev, text })
        .then(() => store.trim(ACCOUNT, KEEP))
        .catch(() => undefined);
      return text;
    },
    async readBytes(path) {
      const fresh = await download(path);
      if (!fresh) throw new StoreFailure('transport', 'not an answer from the server');
      return fresh.bytes;
    },
    write: async (path, content) => void (await call('write', { path }, content)),
    create: async (path, content) => void (await call('create', { path }, content)),
    createBytes: async (path, content) => void (await call('create', { path }, content)),
    remove: async (path) => void (await call('remove', { path })),
    moveFolder: async (from, to) => void (await call('move-folder', { path: from, to })),
    removeFolder: async (path) => void (await call('remove-folder', { path })),
  };

  return {
    folder,
    account: {
      byPassword: true,
      signedIn: () => keys.getItem(SERVER_KEY) !== null,
      accessEnded: () => keys.getItem(ENDED_KEY) !== null,
      email: async () => o.name,
      async signIn(password) {
        const { res, bytes } = await post('sign-in', {}, password).catch(() => {
          throw new Error('The server can’t be reached. Check that it is running and try again.');
        });
        if (!res.ok) throw new Error(said(bytes).message ?? 'The server didn’t answer as expected. Please try again.');
        keys.setItem(SERVER_KEY, '1');
        keys.removeItem(ENDED_KEY);
        o.arrive();
      },
      // Nothing to come back from: the password is asked for on the app's own page.
      finishSignIn: async () => false,
      signOut() {
        keys.removeItem(SERVER_KEY);
        keys.removeItem(ENDED_KEY);
        void post('sign-out').catch(() => undefined);
      },
    },
  };
}
