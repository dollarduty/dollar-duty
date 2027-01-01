// Dropbox for every client of the budget: sign-in (OAuth 2 with PKCE, no server needed) and file access through the
// Dropbox v2 HTTP API. The phone and the command line both reach the budget through this, so a file that another device
// has put in Dropbox is seen by both, and both are refused by Dropbox itself when they would overwrite it. A host gives
// only where the token is kept (`tokens`) and where downloads are kept between runs (`store`); how the person comes back
// from Dropbox's sign-in page is the host's too.
import type { KeyValue } from '../../engine/kv';
import { type BrowseIO, StoreFailure } from '../../engine/sync';

/** The key the token is kept under in the host's `tokens`. Never changed: a phone signed in under it stays signed in. */
export const TOKEN_KEY = 'dollar-duty.dropbox.token';

/** Kept when Dropbox ended the session (a refresh or token was refused), so the landing screen can say why this device is signed out. */
export const ACCESS_ENDED_KEY = 'dollar-duty.dropbox.access-ended';
const ACCESS_ENDED = 'access-ended';

/** A person-facing sentence for a sign-in Dropbox sent back with an error code, never the raw OAuth string. */
export function signInErrorWords(error: string | null | undefined): string {
  if (error === 'access_denied') return 'Dropbox sign-in was cancelled. Try again to connect.';
  if (error === 'temporarily_unavailable' || error === 'server_error')
    return 'Dropbox sign-in is unavailable right now. Please try again.';
  return 'Dropbox sign-in didn’t finish. Please try again.';
}

interface Token {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  appKey: string;
  /** The Dropbox account id; absent on a token saved before it was kept, until `learnAccountId` has found it. */
  accountId?: string;
}

/** A sign-in begun: the page to send the person to, and the verifier its code must be exchanged with. */
export interface SignInStart {
  url: string;
  verifier: string;
}

/** What comes back from Dropbox's sign-in page, to be exchanged for a token. */
export interface SignInFinish {
  code: string;
  verifier: string;
  appKey: string;
  /** The page Dropbox sent the person back to; none when Dropbox showed the code for the person to copy. */
  redirectUri?: string;
}

/** One client's Dropbox: the signed-in account and its files. */
export interface Dropbox {
  signedIn(): boolean;
  /** Whether Dropbox ended this device’s session (refresh or token refused), rather than the person signing out. */
  accessEnded(): boolean;
  /** The signed-in Dropbox account's email address. */
  email(): Promise<string>;
  /**
   * The Dropbox sign-in page for this app key. With no `redirectUri`, Dropbox shows the code for the person to copy.
   * `state` comes back on the redirect as it was sent (the command line's sign-in names its own return in it).
   */
  beginSignIn(appKey: string, redirectUri?: string, state?: string): Promise<SignInStart>;
  /** Exchanges the code Dropbox gave for a token, and keeps it. */
  finishSignIn(o: SignInFinish): Promise<void>;
  /** Forgets the token and everything downloaded, and asks Dropbox to revoke the token. */
  signOut(): void;
  /** The signed-in Dropbox as a budget folder store. `fetch` and `timeoutMs` are there for tests. */
  folder(o: { store: KeptStore; fetch?: Fetch; timeoutMs?: number }): BrowseIO;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** The token as `tokens` keeps it, and the one refresh in flight. */
interface Session {
  load(): Token | null;
  save(token: Token): void;
  /** Forgets the token, and everything downloaded under it. */
  forget(): void;
  /** Dropbox refused the token: forget it and remember why, unless a newer token has replaced it meanwhile. */
  accessEnded(used?: { accessToken?: string; refreshToken?: string }): void;
  accessToken(): Promise<string>;
}

/** Dropbox for a client whose token is kept in `tokens`. */
/**
 * The only permissions sign-in asks for. Dropbox scopes limit kinds of access, not folders (only "App folder" access
 * limits paths, and that can't reach /YNAB, where YNAB 4 keeps budgets). So: list folders (files/list_folder), read files
 * (files/download), write, move and delete files (files/upload, move_v2, delete_v2), and the email shown in Settings
 * (users/get_current_account). Token refresh and revoke need no scope. A new endpoint must fit these, or sign-in asks
 * for more and the App Console's Permissions tab must allow it too.
 */
export const DROPBOX_SCOPES = [
  'files.metadata.read',
  'files.content.read',
  'files.content.write',
  'account_info.read',
] as const;

export function createDropbox(tokens: KeyValue): Dropbox {
  // Everything the open folders have kept, to be forgotten when the account goes.
  const keeping = new Set<{ clear(): Promise<void> }>();
  const forgetDownloads = () => {
    for (const k of keeping) void k.clear().catch(() => undefined);
  };
  let refreshing: Promise<string> | null = null;
  const session: Session = {
    load() {
      try {
        return JSON.parse(tokens.getItem(TOKEN_KEY) ?? 'null');
      } catch {
        return null;
      }
    },
    save(token) {
      tokens.setItem(TOKEN_KEY, JSON.stringify(token));
    },
    forget() {
      tokens.removeItem(TOKEN_KEY);
      forgetDownloads();
    },
    accessEnded(used) {
      const token = session.load();
      if (
        token &&
        used &&
        ((used.accessToken !== undefined && token.accessToken !== used.accessToken) ||
          (used.refreshToken !== undefined && token.refreshToken !== used.refreshToken))
      )
        return;
      tokens.removeItem(TOKEN_KEY);
      tokens.setItem(ACCESS_ENDED_KEY, ACCESS_ENDED);
      forgetDownloads();
    },
    async accessToken() {
      const token = session.load();
      if (!token) throw new Error('Not signed in to Dropbox');
      if (Date.now() < token.expiresAt - 60_000) return token.accessToken;
      // Downloads run side by side: they share the one refresh in flight, and all hear how it ended.
      refreshing ??= refresh(session, token).finally(() => {
        refreshing = null;
      });
      return refreshing;
    },
  };

  return {
    signedIn: () => session.load() !== null,
    accessEnded: () => tokens.getItem(ACCESS_ENDED_KEY) === ACCESS_ENDED,

    email: async () =>
      (
        await rpc<{ email: string }>(
          retrying(within(globalThis.fetch, REQUEST_TIMEOUT)),
          session,
          'users/get_current_account',
          null,
        )
      ).email,

    async beginSignIn(appKey, redirectUri, state) {
      const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
      const challenge = base64Url(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
      );
      const params = new URLSearchParams({
        client_id: appKey,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        token_access_type: 'offline',
        scope: DROPBOX_SCOPES.join(' '),
        ...(redirectUri !== undefined && { redirect_uri: redirectUri }),
        ...(state !== undefined && { state }),
      });
      return { url: `https://www.dropbox.com/oauth2/authorize?${params}`, verifier };
    },

    async finishSignIn({ code, verifier, appKey, redirectUri }) {
      const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({
          code,
          grant_type: 'authorization_code',
          code_verifier: verifier,
          client_id: appKey,
          ...(redirectUri !== undefined && { redirect_uri: redirectUri }),
        }),
      });
      if (!res.ok) {
        await res.text();
        throw new Error('Couldn’t finish signing in to Dropbox. Please try again.');
      }
      const body = await res.json();
      session.save({
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        expiresAt: Date.now() + body.expires_in * 1000,
        appKey,
        ...(typeof body.account_id === 'string' && body.account_id && { accountId: body.account_id }),
      });
      tokens.removeItem(ACCESS_ENDED_KEY);
    },

    signOut() {
      const token = session.load();
      session.forget();
      tokens.removeItem(ACCESS_ENDED_KEY);
      if (token) {
        fetch('https://api.dropboxapi.com/2/auth/token/revoke', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token.accessToken}` },
        }).catch(() => {});
      }
    },

    folder: (o) => dropboxFolder(session, keeping, o),
  };
}

async function refresh(session: Session, token: Token): Promise<string> {
  // Inside a sync too, so it may not hang either.
  const res = await within(globalThis.fetch, REQUEST_TIMEOUT)('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: token.refreshToken,
      client_id: token.appKey,
    }),
  });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      session.accessEnded({ refreshToken: token.refreshToken });
      throw new StoreFailure('signed-out', 'Dropbox session expired. Please sign in again.');
    }
    throw new Error('Dropbox session expired. Please sign in again.');
  }
  const body = await res.json();
  const fresh = { ...token, accessToken: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  session.save(fresh);
  return fresh.accessToken;
}

// Dropbox-API-Arg is an HTTP header, so non-ASCII characters in paths must be escaped.
function apiArg(arg: unknown): string {
  return JSON.stringify(arg).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** How long one request may take before it is cancelled. A sync holds the lock every tab waits for meanwhile. */
const REQUEST_TIMEOUT = 30_000;

export type Fetch = typeof globalThis.fetch;

const TIMED_OUT = 'Dropbox didn’t answer in time. Your entries are saved on this phone; try again in a moment.';

/**
 * `fetch` that gives up when Dropbox goes quiet for `timeoutMs`: no answer, or a body that stops arriving. A large
 * download that keeps coming, however slowly, is not cut off. Giving up cancels the request (not only ignores its
 * answer), so an answer that comes late can't write anything once the sync that asked has failed and another started.
 */
function within(fetch: Fetch, timeoutMs: number): Fetch {
  return async (input, init) => {
    const abort = new AbortController();
    let timer = setTimeout(() => abort.abort(), timeoutMs);
    const quiet = () => {
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(), timeoutMs);
    };
    // A request that never reached Dropbox, or got no answer in time (Safari says only "Load failed").
    const timedOut = (e: unknown) =>
      new StoreFailure('transport', abort.signal.aborted ? TIMED_OUT : String((e as Error)?.message ?? e));
    let res: Response;
    try {
      res = await fetch(input, { ...init, signal: abort.signal });
    } catch (e) {
      clearTimeout(timer);
      throw timedOut(e);
    }
    if (!res.body) {
      clearTimeout(timer);
      return res;
    }
    const reader = res.body.getReader();
    // The fetch's own body only fails on abort if the network layer honours it; racing this makes sure.
    const aborted = new Promise<never>((_, reject) =>
      abort.signal.addEventListener('abort', () => reject(new StoreFailure('transport', TIMED_OUT)), { once: true }),
    );
    aborted.catch(() => undefined);
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await Promise.race([reader.read(), aborted]);
          if (done) {
            clearTimeout(timer);
            controller.close();
          } else {
            quiet();
            controller.enqueue(value);
          }
        } catch (e) {
          clearTimeout(timer);
          void reader.cancel().catch(() => undefined);
          controller.error(timedOut(e));
        }
      },
      cancel: () => {
        clearTimeout(timer);
        return reader.cancel();
      },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
}

/** Most times a throttled request is sent again, and the longest Dropbox's `Retry-After` is waited for. */
const RETRIES = 3;
const MAX_WAIT = 30_000;

/** Seconds (or an HTTP date) from `Retry-After`, in ms; null if absent or unreadable. */
function retryAfter(res: Response): number | null {
  const v = res.headers.get('Retry-After');
  if (!v) return null;
  const ms = /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

/**
 * `fetch` that sends a request again when Dropbox says to slow down (429) or is busy (503), a few times, after the
 * `Retry-After` it gives (else 1, 2, 4 s). Only for requests that did nothing when refused: a refused upload in "add"
 * mode is not retried, so a conflict (409) still surfaces and the publish fails loudly.
 */
function retrying(
  fetch: Fetch,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Fetch {
  return async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(input, init);
      if ((res.status !== 429 && res.status !== 503) || attempt >= RETRIES) return res;
      void res.body?.cancel().catch(() => undefined);
      await wait(Math.min(retryAfter(res) ?? 1000 * 2 ** attempt, MAX_WAIT));
    }
  };
}

/**
 * `fetch` that sends a read once more when the connection dropped. Only for reads: an upload that dropped may have landed.
 * Not after a timeout, which already waited its full time while the sync holds the lock.
 */
function onceMore(fetch: Fetch): Fetch {
  return async (input, init) => {
    try {
      return await fetch(input, init);
    } catch (e) {
      if (!(e instanceof StoreFailure && e.kind === 'transport' && e.detail !== TIMED_OUT)) throw e;
      return fetch(input, init);
    }
  };
}

async function rpc<T>(fetch: Fetch, session: Session, endpoint: string, arg: unknown): Promise<T> {
  const token = await session.accessToken();
  const res = await fetch(`https://api.dropboxapi.com/2/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(arg),
  });
  if (!res.ok) throw refused(session, res.status, await res.text(), token);
  return res.json();
}

/**
 * A refusal as the engine can word it, read from Dropbox's error_summary (e.g. "path/conflict/file/.."), not the status:
 * Dropbox answers 409 for most of its errors.
 */
function refused(session: Session, status: number, body: string, usedToken?: string): Error {
  let summary = '';
  try {
    summary = String((JSON.parse(body) as { error_summary?: unknown }).error_summary ?? '');
  } catch {
    // not JSON: a gateway's page, or empty
  }
  const parts = summary.split('/');
  if (status === 401 || parts[0] === 'expired_access_token' || parts[0] === 'invalid_access_token') {
    session.accessEnded({ accessToken: usedToken });
    return new StoreFailure('signed-out', summary || String(status));
  }
  if (parts.includes('conflict')) return new StoreFailure('conflict', summary);
  if (parts.includes('insufficient_space')) return new StoreFailure('no-space', summary);
  return new DropboxError(status, body, summary);
}

class DropboxError extends Error {
  constructor(
    public status: number,
    public body: string,
    summary = '',
  ) {
    super(
      status === 429 || status >= 500
        ? `Dropbox didn’t respond (${status}). Try again in a moment.`
        : `Dropbox refused the request (${status}${summary ? `: ${summary}` : ''}).`,
    );
  }
  get notFound() {
    return this.status === 409 && this.body.includes('not_found');
  }
}

interface FolderEntry {
  name: string;
  path: string;
  isFolder: boolean;
  /** When a file was last changed in Dropbox (ISO 8601); folders have none. */
  modified?: string;
  /** The file's revision: a new one each time it changes. Folders have none. */
  rev?: string;
}

async function listFolder(fetch: Fetch, session: Session, path: string): Promise<FolderEntry[]> {
  type Page = {
    entries: { '.tag': string; name: string; path_display: string; server_modified?: string; rev?: string }[];
    cursor: string;
    has_more: boolean;
  };
  let page = await rpc<Page>(fetch, session, 'files/list_folder', { path: path === '/' ? '' : path, limit: 2000 });
  const entries = [...page.entries];
  while (page.has_more) {
    page = await rpc<Page>(fetch, session, 'files/list_folder/continue', { cursor: page.cursor });
    entries.push(...page.entries);
  }
  return entries.map((e) => ({
    name: e.name,
    path: e.path_display,
    isFolder: e['.tag'] === 'folder',
    modified: e.server_modified,
    rev: e.rev,
  }));
}

/** A downloaded file as kept between launches: the revision it is, and its text. */
export interface KeptFile {
  rev: string;
  text: string;
}

/** Downloaded files that outlive the page. `account` keeps one Dropbox account's files apart from another's. Never throws. */
export interface KeptStore {
  get(account: string, path: string): Promise<KeptFile | null>;
  put(account: string, path: string, file: KeptFile): Promise<void>;
  /** The paths kept for this account, all of them. */
  paths(account: string): Promise<string[]>;
  drop(account: string, paths: string[]): Promise<void>;
  /** Drops the least recently stored files until no more than `maxChars` of text is kept for this account. */
  trim(account: string, maxChars: number): Promise<void>;
  /** Everything, for every account. */
  clear(): Promise<void>;
}

/** The most text kept per account, in characters: a budget's Budget.yfull is megabytes, and the browser may evict a store that grows large. */
const KEEP_LIMIT = 50_000_000;

/** The key files were kept under before the account id was known: it holds the refresh token, so nothing new is written to it once the id is. */
function legacyKey(t: Token): string {
  return `${t.appKey}:${t.refreshToken}`;
}

/** Asks Dropbox for the account id of a token that has none, and keeps it. Throws when it can't be asked or answers without one. */
async function learnAccountId(fetch: Fetch, session: Session): Promise<void> {
  const asked = session.load();
  if (!asked) return;
  const { account_id } = await rpc<{ account_id?: unknown }>(fetch, session, 'users/get_current_account', null);
  if (typeof account_id !== 'string' || !account_id) throw new Error('Dropbox gave no account id');
  const now = session.load();
  // Not for a token that was signed out or replaced while asking.
  if (now && now.refreshToken === asked.refreshToken) session.save({ ...now, accountId: account_id });
}

/**
 * Moves what is kept under `from` to `to`, a file at a time. A file leaves `from` only once it is read back from `to`,
 * so a write that fails, or is quietly lost, leaves it where it was. A file already under `to` is newer: it stays.
 */
async function moveKept(store: KeptStore, from: string, to: string): Promise<void> {
  for (const path of await store.paths(from)) {
    const file = await store.get(from, path);
    if (!file) continue;
    if (!(await store.get(to, path))) await store.put(to, path, file);
    if (await store.get(to, path)) await store.drop(from, [path]);
  }
}

/** The signed-in Dropbox as a budget folder store. What it downloads is forgotten through `keeping` when the account goes. */
function dropboxFolder(
  session: Session,
  keeping: Set<{ clear(): Promise<void> }>,
  o: { fetch?: Fetch; timeoutMs?: number; store: KeptStore },
): BrowseIO {
  const timed = within(o.fetch ?? ((input, init) => globalThis.fetch(input, init)), o.timeoutMs ?? REQUEST_TIMEOUT);
  const fetch = retrying(timed);
  const reads = onceMore(fetch);
  // Each file's revision as the last listing of its folder gave it, and what was downloaded of which revision. A file
  // read at the revision last listed is not downloaded again: a budget's Budget.yfull is megabytes, and a sync lists
  // the device folders before reading it (src/engine/sync/open-folder.ts), so the listed revision is the current one. A file never
  // listed is always downloaded.
  const listed = new Map<string, string>();
  // What was downloaded of which revision is also kept between launches (`store`), under the signed-in account, so a
  // launch downloads only what changed since. Whatever the store does wrong, the file is simply downloaded.
  const kept = new Map<string, { rev: string; text: string }>();
  const store = o.store;
  // The key the signed-in account's files are kept under: its id. A token saved before ids were kept asks for it once
  // per page (offline, it can't, and the old key stays in use meanwhile), and what was kept under the old key is moved
  // over the first time the id is known. Any failure leaves the old key as it was.
  let asked: Promise<void> | null = null;
  let moved: Promise<void> | null = null;
  const accountKey = async (): Promise<string | null> => {
    let t = session.load();
    if (!t) return null;
    if (!t.accountId) {
      asked ??= learnAccountId(timed, session).catch(() => undefined);
      await asked;
      t = session.load();
      if (!t) return null;
    }
    const id = t.accountId;
    if (!id) return legacyKey(t);
    const from = legacyKey(t);
    moved ??= moveKept(store, from, id).catch(() => undefined);
    await moved;
    return id;
  };
  const safe = async <T>(op: (account: string) => Promise<T>): Promise<T | null> => {
    try {
      const account = await accountKey();
      if (!account) return null;
      return await op(account);
    } catch {
      return null;
    }
  };
  let trimmed = false;
  keeping.add({
    clear: async () => {
      kept.clear();
      listed.clear();
      await store.clear();
    },
  });
  const key = (path: string) => path.toLowerCase();
  /** Keeps `text` as the file's `rev`, in memory and between launches; trims the store once. */
  const remember = async (path: string, rev: string, text: string) => {
    kept.set(key(path), { rev, text });
    await safe(async (a) => {
      await store.put(a, key(path), { rev, text });
      if (!trimmed) {
        trimmed = true;
        await store.trim(a, KEEP_LIMIT);
      }
    });
  };
  /** After an upload: keeps the text at its new revision so the next read skips its download; without one, drops it. */
  const keepUpload = async (path: string, text: string, rev: string | null) => {
    if (rev) return remember(path, rev, text);
    kept.delete(key(path));
    await safe((a) => store.drop(a, [key(path)]));
  };
  const io: BrowseIO = {
    async list(path) {
      return (await io.entries(path)).map((e) => e.name);
    },

    async entries(path) {
      try {
        const found = await listFolder(reads, session, path);
        const inFolder = `${key(path).replace(/\/+$/, '')}/`;
        for (const k of [...listed.keys()])
          if (k.startsWith(inFolder) && !k.slice(inFolder.length).includes('/')) listed.delete(k);
        for (const e of found) if (e.rev) listed.set(key(e.path), e.rev);
        // Files no longer in this folder are not kept.
        const here = new Set(found.map((e) => key(e.path)));
        const gone = (await safe((a) => store.paths(a)))?.filter(
          (p) => p.startsWith(inFolder) && !p.slice(inFolder.length).includes('/') && !here.has(p),
        );
        for (const p of gone ?? []) kept.delete(p);
        if (gone?.length) await safe((a) => store.drop(a, gone));
        return found.map((e) => ({ name: e.name, folder: e.isFolder, ...(e.modified && { modified: e.modified }) }));
      } catch (e) {
        if (e instanceof DropboxError && e.notFound) return [];
        throw e;
      }
    },

    async read(path) {
      const rev = listed.get(key(path));
      let have = kept.get(key(path));
      if (rev && !have) {
        have = (await safe((a) => store.get(a, key(path)))) ?? undefined;
        if (have) kept.set(key(path), have);
      }
      if (rev && have?.rev === rev) return have.text;
      const token = await session.accessToken();
      const res = await reads('https://content.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Dropbox-API-Arg': apiArg({ path }) },
      });
      if (!res.ok) throw refused(session, res.status, await res.text(), token);
      const text = await res.text();
      // The revision downloaded, as Dropbox says it; the one listed if it doesn't.
      const got = revOf(res.headers.get('Dropbox-API-Result')) ?? rev;
      if (got) await remember(path, got, text);
      return text;
    },

    async write(path, content) {
      const rev = await upload(fetch, session, path, new TextEncoder().encode(content), 'overwrite');
      await keepUpload(path, content, rev);
    },

    /** Dropbox's "add" mode without renaming: fails if the file is already there. */
    async create(path, content) {
      const rev = await upload(timed, session, path, new TextEncoder().encode(content), 'add');
      await keepUpload(path, content, rev);
    },

    /** Not kept on the phone: backups are read rarely, and are large. */
    async readBytes(path) {
      const token = await session.accessToken();
      const res = await reads('https://content.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Dropbox-API-Arg': apiArg({ path }) },
      });
      if (!res.ok) throw refused(session, res.status, await res.text(), token);
      return new Uint8Array(await res.arrayBuffer());
    },

    async createBytes(path, content) {
      await upload(timed, session, path, content, 'add');
    },

    async remove(path) {
      kept.delete(key(path));
      await safe((a) => store.drop(a, [key(path)]));
      try {
        await rpc(timed, session, 'files/delete_v2', { path });
      } catch (e) {
        if (!(e instanceof DropboxError && e.notFound)) throw e;
      }
    },

    /** Dropbox's move without renaming: refused when `to` is taken. Nothing kept of the old paths is read again. */
    async moveFolder(from, to) {
      await forgetUnder(from);
      await rpc(timed, session, 'files/move_v2', {
        from_path: from,
        to_path: to,
        autorename: false,
        allow_ownership_transfer: false,
      });
    },

    async removeFolder(path) {
      await forgetUnder(path);
      try {
        await rpc(timed, session, 'files/delete_v2', { path });
      } catch (e) {
        if (!(e instanceof DropboxError && e.notFound)) throw e;
      }
    },
  };
  /** Drops what is kept of every file under `path`: a folder moved or deleted is not read from what the phone kept. */
  async function forgetUnder(path: string) {
    const inFolder = `${key(path).replace(/\/+$/, '')}/`;
    for (const k of [...kept.keys()]) if (k.startsWith(inFolder)) kept.delete(k);
    for (const k of [...listed.keys()]) if (k.startsWith(inFolder)) listed.delete(k);
    const stale = (await safe((a) => store.paths(a)))?.filter((p) => p.startsWith(inFolder));
    if (stale?.length) await safe((a) => store.drop(a, stale));
  }
  return io;
}

function revOf(result: string | null): string | null {
  try {
    return result ? ((JSON.parse(result) as { rev?: string }).rev ?? null) : null;
  } catch {
    return null;
  }
}

async function upload(
  fetch: Fetch,
  session: Session,
  path: string,
  content: Uint8Array,
  mode: 'overwrite' | 'add',
): Promise<string | null> {
  const token = await session.accessToken();
  const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': apiArg({ path, mode, autorename: false, mute: true }),
    },
    body: content as BodyInit,
  });
  if (!res.ok) throw refused(session, res.status, await res.text(), token);
  // Dropbox answers with the new file's metadata, including its revision, which the next listing will give too.
  return revOf(await res.text().catch(() => null));
}

/** Downloads kept only while this process runs: a host with nowhere to keep them between runs. */
export function memoryKept(): KeptStore {
  const files = new Map<string, KeptFile & { at: number }>();
  const id = (account: string, path: string) => `${account}\n${path}`;
  const paths = async (account: string) =>
    [...files.keys()].filter((k) => k.startsWith(`${account}\n`)).map((k) => k.slice(account.length + 1));
  let at = 0;
  return {
    get: async (account, path) => {
      const f = files.get(id(account, path));
      return f ? { rev: f.rev, text: f.text } : null;
    },
    put: async (account, path, file) => void files.set(id(account, path), { ...file, at: at++ }),
    paths,
    drop: async (account, drop) => {
      for (const p of drop) files.delete(id(account, p));
    },
    async trim(account, maxChars) {
      const mine = (await paths(account))
        .flatMap((p) => {
          const f = files.get(id(account, p));
          return f ? [{ p, f }] : [];
        })
        .sort((a, b) => a.f.at - b.f.at);
      let total = mine.reduce((n, r) => n + r.f.text.length, 0);
      for (const r of mine) {
        if (total <= maxChars) break;
        total -= r.f.text.length;
        files.delete(id(account, r.p));
      }
    },
    clear: async () => files.clear(),
  };
}
