// The phone's Dropbox: the shared Dropbox client (src/adapters/dropbox) with its token in this origin's localStorage, its downloads
// in IndexedDB, and the sign-in done by leaving for Dropbox's page and coming back to this one.
import { createDropbox, type Fetch, type KeptFile, type KeptStore, signInErrorWords } from '../dropbox';
import { isSignInReturn, SIGN_IN_RETURN } from '../../engine/prefs/site';
import { DATABASES, idbStore } from './idb';

export type { KeptStore } from '../dropbox';

/** The PKCE verifier a sign-in began with, kept for the return; the connect demo's mock sign-in uses the same key. */
export const VERIFIER_KEY = 'dollar-duty.dropbox.verifier';

/** The phone's one Dropbox. Its token is under the same localStorage key it always was, so a signed-in phone stays signed in. */
const dropbox = createDropbox({
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
});

/** The page Dropbox sent the person back to: the sign-in is finished against the address it was begun with. */
function redirectUri(): string {
  return location.origin + location.pathname;
}

/** Leaves for Dropbox's sign-in page; it sends the person back to / (site.ts SIGN_IN_RETURN), whichever view they get. */
export async function startSignIn(appKey: string): Promise<void> {
  const returnUri = location.origin + SIGN_IN_RETURN;
  const { url, verifier } = await dropbox.beginSignIn(appKey, returnUri);
  sessionStorage.setItem(VERIFIER_KEY, JSON.stringify({ verifier, appKey }));
  location.assign(url);
}

/** Finishes sign-in when Dropbox redirects back with ?code=. Returns true if a sign-in completed. */
export async function completeSignIn(): Promise<boolean> {
  if (!isSignInReturn(location.search)) return false;
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const error = params.get('error_description') ?? params.get('error');
  history.replaceState(null, '', redirectUri());
  if (error || !code) throw new Error(signInErrorWords(error));

  const saved = sessionStorage.getItem(VERIFIER_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  if (!saved) throw new Error('Dropbox sign-in expired. Please try again.');
  const { verifier, appKey } = JSON.parse(saved);
  await dropbox.finishSignIn({ code, verifier, appKey, redirectUri: redirectUri() });
  return true;
}

export const isSignedIn = (): boolean => dropbox.signedIn();
export const accessEnded = (): boolean => dropbox.accessEnded();
export const signOut = (): void => dropbox.signOut();
/** The signed-in Dropbox account's email address. */
export const accountEmail = (): Promise<string> => dropbox.email();

/** The signed-in Dropbox as a budget folder store, its downloads kept in IndexedDB. `fetch` and `timeoutMs` are there for tests. */
export function dropboxFolder(o: { fetch?: Fetch; timeoutMs?: number; store?: KeptStore } = {}) {
  return dropbox.folder({ ...o, store: o.store ?? idbKept() });
}

/** What the last launch downloaded, in IndexedDB. Where it can't be used (a private window), nothing is kept. */
export function idbKept(factory: IDBFactory | undefined = globalThis.indexedDB): KeptStore {
  const run = idbStore(() => factory, DATABASES.dropbox, 'files', { resolveWhenBlocked: true });
  type Row = KeptFile & { at: number };
  const id = (account: string, path: string) => `${account}\n${path}`;
  const range = (account: string) => IDBKeyRange.bound(`${account}\n`, `${account}\n\uffff`);
  const paths = async (account: string) =>
    ((await run('readonly', (s) => s.getAllKeys(range(account)))) ?? []).map((k) =>
      String(k).slice(account.length + 1),
    );
  return {
    async get(account, path) {
      const row = (await run('readonly', (s) => s.get(id(account, path)))) as Row | null | undefined;
      return row && typeof row.rev === 'string' && typeof row.text === 'string'
        ? { rev: row.rev, text: row.text }
        : null;
    },
    async put(account, path, file) {
      await run('readwrite', (s) => s.put({ ...file, at: Date.now() }, id(account, path)));
    },
    paths,
    async drop(account, drop) {
      for (const p of drop) await run('readwrite', (s) => s.delete(id(account, p)));
    },
    async trim(account, maxChars) {
      const rows: { key: string; size: number; at: number }[] = [];
      const keys = await paths(account);
      const all = (await run('readonly', (s) => s.getAll(range(account)))) as Row[] | null;
      if (!all || all.length !== keys.length) return;
      for (const [i, r] of all.entries()) rows.push({ key: keys[i], size: r.text.length, at: r.at ?? 0 });
      let total = rows.reduce((n, r) => n + r.size, 0);
      for (const r of rows.sort((a, b) => a.at - b.at)) {
        if (total <= maxChars) break;
        total -= r.size;
        await run('readwrite', (s) => s.delete(id(account, r.key)));
      }
    },
    async clear() {
      await run('readwrite', (s) => s.clear());
    },
  };
}
