// The dev-only connect demo ("?demo=connect"): the phone's real landing page, sign-in return, starter budget and launch
// screen, with Dropbox itself mocked. The dev server's mock authorize page (build/demo-dropbox.ts) sends the browser back
// to /?demo=connect&code=… or ?error=access_denied, exactly where Dropbox would send it; here the token exchange and the
// Dropbox folder are simulated in this tab's sessionStorage, so nothing touches the real Dropbox or the real budget.
//
// Try the states of a new user connecting on a phone:
//   /?demo=connect                 fresh landing → Connect Dropbox → mock sign-in → starter budget
//   /?demo=connect&ended=1         back from Dropbox having ended the session (Connect reconnects without a starter)
//   /?demo=connect&reset=1         forget this tab's demo account, settings and mock Dropbox folder
// The mock sign-in page has dev-only options for an existing budget, a failed or expired sign-in, a slow connection,
// being offline, and a Dropbox error.
import { budgetKeys, type Env, type Journal } from '../../engine/budget/session';
import { APPEARANCE_KEY, createSettings } from '../../engine/prefs';
import type { Device } from '../../engine/prefs/device';
import { isSignInReturn, SIGN_IN_RETURN } from '../../engine/prefs/site';
import { browserScreen, deviceView } from '../../engine/prefs/view';
import { type KeyValue, memoryKeyValue, readJSON, scopedKeyValue } from '../../engine/kv';
import { type BrowseIO, type Entity, grantingLocks, MemoryIO, StoreFailure, withSyncLock } from '../../engine/sync';
import { createDropbox, signInErrorWords } from '../dropbox';
import { browserBank } from './bank';
import { builtInAppKey, DEFAULT_APP_KEY, SITE, STORAGE_PREFIX } from './config';
import { VERIFIER_KEY } from './dropbox';
import type { Phone } from './phone';

export const DEMO_CONNECT_MOCK_KEY = 'dollar-duty.demo-dropbox';
export const DEMO_CONNECT_FILES_KEY = 'dollar-duty.demo-connect-files';
export const DEMO_CONNECT_ACCOUNT_KEY = 'dollar-duty.demo-connect-account';
/** Same path as the dev server's mock Dropbox page (build/demo-dropbox.ts). */
export const DEMO_CONNECT_AUTHORIZE_PATH = '/__demo/dropbox/authorize';

export type MockFolder = 'empty' | 'existing';
export type MockAllow = 'ok' | 'exchange-fails' | 'expired';
export type MockNetwork = 'normal' | 'slow' | 'offline' | 'error';

/** What the mock Dropbox page chose for this sign-in; the page writes it, this module reads it on the way back. */
export interface MockDropboxOptions {
  /** What is in the mock account's YNAB folder: nothing, or the sample budget. */
  folder: MockFolder;
  /** What pressing Allow does: signs in, fails the token exchange, or returns without the app's verifier. */
  allow: MockAllow;
  /** How the mock Dropbox answers once the app is back: at once, slowly, offline, or with an error. */
  network: MockNetwork;
}

interface MockAccountState {
  signedIn: boolean;
  accessEnded: boolean;
  email: string;
}

/** This tab's sessionStorage, with an in-memory fallback where the browser refuses it. */
function sessionKeyValue(): KeyValue & { removeWhere(predicate: (key: string) => boolean): void } {
  const fallback = new Map<string, string>();
  const storage = () => {
    try {
      return globalThis.sessionStorage;
    } catch {
      return undefined;
    }
  };
  const read = (key: string): string | null => {
    try {
      return storage()?.getItem(key) ?? null;
    } catch {
      return fallback.get(key) ?? null;
    }
  };
  return {
    getItem: read,
    setItem(key, value) {
      try {
        const s = storage();
        if (s) return s.setItem(key, value);
      } catch {}
      fallback.set(key, value);
    },
    removeItem(key) {
      try {
        const s = storage();
        if (s) s.removeItem(key);
      } catch {}
      fallback.delete(key);
    },
    removeWhere(predicate) {
      try {
        const s = storage();
        if (s) {
          const keys: string[] = [];
          for (let i = 0; i < s.length; i++) {
            const key = s.key(i);
            if (key) keys.push(key);
          }
          for (const key of keys) if (predicate(key)) s.removeItem(key);
        }
      } catch {}
      for (const key of [...fallback.keys()]) if (predicate(key)) fallback.delete(key);
    },
  };
}

/** The look is the device's, kept in the browser as the real app keeps it; every other demo key lives in this tab only. */
const browserStorage: KeyValue = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
};

/** What the mock Dropbox page chose, or the defaults. */
export function readMockOptions(storage: KeyValue = sessionKeyValue()): MockDropboxOptions {
  const raw = readJSON<Partial<MockDropboxOptions> | null>(storage, DEMO_CONNECT_MOCK_KEY, null) ?? {};
  return {
    folder: raw.folder === 'existing' ? 'existing' : 'empty',
    allow: raw.allow === 'exchange-fails' || raw.allow === 'expired' ? raw.allow : 'ok',
    network: raw.network === 'slow' || raw.network === 'offline' || raw.network === 'error' ? raw.network : 'normal',
  };
}

function writeMockOptions(storage: KeyValue, options: MockDropboxOptions): void {
  storage.setItem(DEMO_CONNECT_MOCK_KEY, JSON.stringify(options));
}

/**
 * The mock Dropbox sign-in page's address for `appKey`: the same parameters the real Dropbox page gets (PKCE challenge,
 * scopes, redirect and state), on the dev server instead of dropbox.com.
 */
export async function mockAuthorizeUrl(appKey: string, returnUri: string): Promise<{ url: string; verifier: string }> {
  const { url: real, verifier } = await createDropbox(memoryKeyValue()).beginSignIn(appKey, returnUri);
  const query = new URL(real).search;
  const mock = new URL(DEMO_CONNECT_AUTHORIZE_PATH, returnUri);
  mock.search = query;
  return { url: mock.toString(), verifier };
}

/** A mock Dropbox folder kept in sessionStorage, so it survives the sign-in page's navigation and reloads in this tab. */
function connectFolder(options: {
  storage: KeyValue;
  mock: MockDropboxOptions;
  existingFolder: () => Promise<MemoryIO>;
}): BrowseIO {
  const { storage, mock, existingFolder } = options;
  let loading: Promise<MemoryIO> | null = null;
  const save = (io: MemoryIO) =>
    storage.setItem(
      DEMO_CONNECT_FILES_KEY,
      JSON.stringify({ scenario: mock.folder, files: Object.fromEntries(io.files) }),
    );
  const load = async (): Promise<MemoryIO> => {
    const stored = readJSON<{ scenario?: string; files?: Record<string, string> } | null>(
      storage,
      DEMO_CONNECT_FILES_KEY,
      null,
    );
    if (stored?.scenario === mock.folder && stored.files) return new MemoryIO(new Map(Object.entries(stored.files)));
    const io = mock.folder === 'existing' ? await existingFolder() : new MemoryIO();
    save(io);
    return io;
  };
  const io = () =>
    (loading ??= load().catch((e: unknown) => {
      loading = null;
      throw e;
    }));
  const slow = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const run = async <T>(work: (folder: MemoryIO) => Promise<T>, changed = false): Promise<T> => {
    if (mock.network === 'offline' || mock.network === 'error') {
      await slow(250);
      throw mock.network === 'offline'
        ? new Error('Failed to fetch')
        : new StoreFailure('transport', 'Dropbox answered 500');
    }
    if (mock.network === 'slow') await slow(500);
    const folder = await io();
    const out = await work(folder);
    if (changed) save(folder);
    return out;
  };
  return {
    list: (path) => run((f) => f.list(path)),
    entries: (path) => run((f) => f.entries(path)),
    read: (path) => run((f) => f.read(path)),
    write: (path, content) => run((f) => f.write(path, content), true),
    create: (path, content) => run((f) => f.create(path, content), true),
    readBytes: (path) => run((f) => f.readBytes(path)),
    createBytes: (path, content) => run((f) => f.createBytes(path, content), true),
    remove: (path) => run((f) => f.remove(path), true),
    moveFolder: (from, to) => run((f) => f.moveFolder(from, to), true),
    removeFolder: (path) => run((f) => f.removeFolder(path), true),
  };
}

/** The connect demo's environment: signed out on first arrival, or signed in as the mock account left it. */
export function createConnectEnv(ports: { existingFolder: () => Promise<MemoryIO> }): Phone {
  const app = sessionKeyValue();
  // `?reset=1` starts the whole demo over in this tab.
  if (new URLSearchParams(location.search).has('reset')) {
    app.removeWhere((key) => key.startsWith(STORAGE_PREFIX) || key.startsWith('dd.'));
    const url = new URL(location.href);
    url.searchParams.delete('reset');
    history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  const mock = readMockOptions(app);
  const deviceKey = (key: string) => (key === APPEARANCE_KEY ? browserStorage : app);
  const storage: KeyValue = {
    getItem: (key) => deviceKey(key).getItem(key),
    setItem: (key, value) => deviceKey(key).setItem(key, value),
    removeItem: (key) => deviceKey(key).removeItem(key),
  };
  const settings = createSettings(storage, { prefix: STORAGE_PREFIX, defaultAppKey: DEFAULT_APP_KEY });

  const storedAccount = readJSON<Partial<MockAccountState> | null>(app, DEMO_CONNECT_ACCOUNT_KEY, null);
  const state: MockAccountState = {
    signedIn: storedAccount?.signedIn === true,
    accessEnded:
      storedAccount?.accessEnded === true ||
      (!storedAccount && new URLSearchParams(location.search).get('ended') === '1'),
    email: typeof storedAccount?.email === 'string' ? storedAccount.email : 'demo@example.com',
  };
  const saveAccount = () => app.setItem(DEMO_CONNECT_ACCOUNT_KEY, JSON.stringify(state));
  if (!storedAccount) saveAccount();

  const cached = new Map<string, Entity[]>();
  const scoped = scopedKeyValue(storage, STORAGE_PREFIX);
  const locks = grantingLocks();
  const journal: Journal = { ...scoped, onOtherTab: () => undefined };
  const env: Env = {
    journal,
    snapshot: {
      load: async (path) => cached.get(path) ?? null,
      save: async (path, entities) => void cached.set(path, entities),
    },
    folder: connectFolder({ storage: app, mock, existingFolder: ports.existingFolder }),
    exclusive: (fn, onWaiting) => withSyncLock('dollar-duty-sync-demo', fn, { locks, onWaiting }),
    clock: Date.now,
    newId: () => crypto.randomUUID().toUpperCase(),
    durable: () => undefined,
    network: {
      online: () => (mock.network === 'offline' ? false : (globalThis.navigator?.onLine ?? true)),
      onWake: () => undefined,
    },
  };

  const account: Device['account'] = {
    signedIn: () => state.signedIn,
    accessEnded: () => state.accessEnded,
    email: async () => state.email || 'demo@example.com',
    // Like the browser's sign-in: keep the app key and PKCE verifier, then leave for Dropbox's page.
    signIn: async (appKey) => {
      settings.prefs.set({ appKey });
      const { url, verifier } = await mockAuthorizeUrl(appKey, `${location.origin}${SIGN_IN_RETURN}?demo=connect`);
      app.setItem(VERIFIER_KEY, JSON.stringify({ verifier, appKey }));
      location.assign(url);
    },
    // Like the browser's return from Dropbox: clear the code/error from the address, check the verifier, exchange the
    // code and sign in. The mock exchange fails when the mock page was set to fail it (the expired choice removed the
    // verifier itself, so it takes the missing-verifier path).
    finishSignIn: async () => {
      if (!isSignInReturn(location.search)) return false;
      const params = new URLSearchParams(location.search);
      const code = params.get('code');
      const error = params.get('error_description') ?? params.get('error');
      history.replaceState(null, '', `${location.pathname}?demo=connect${location.hash}`);
      // The mock page's "when you tap Allow" choice is used once; the next sign-in starts from "Signs in".
      const allow = mock.allow;
      if (allow !== 'ok') writeMockOptions(app, { ...readMockOptions(app), allow: 'ok' });
      if (error || !code) throw new Error(signInErrorWords(error));
      const saved = app.getItem(VERIFIER_KEY);
      app.removeItem(VERIFIER_KEY);
      if (!saved) throw new Error('Dropbox sign-in expired. Please try again.');
      if (mock.network === 'slow') await new Promise((resolve) => setTimeout(resolve, 500));
      if (allow === 'exchange-fails') throw new Error('Couldn’t finish signing in to Dropbox. Please try again.');
      state.signedIn = true;
      state.accessEnded = false;
      saveAccount();
      return true;
    },
    signOut: () => {
      state.signedIn = false;
      state.accessEnded = false;
      saveAccount();
    },
    // Like the browser's wipe on sign-out, but only this tab's demo keys; the mock Dropbox's folder and options stay, and
    // this browser's device identity in each budget stays as the real wipe keeps it.
    forgetBrowser: async () => {
      const devices = `${STORAGE_PREFIX}${budgetKeys().devices}`;
      app.removeWhere(
        (key) =>
          key.startsWith(STORAGE_PREFIX) &&
          key !== DEMO_CONNECT_MOCK_KEY &&
          key !== DEMO_CONNECT_FILES_KEY &&
          key !== DEMO_CONNECT_ACCOUNT_KEY &&
          key !== devices,
      );
      saveAccount();
    },
  };

  // The connect demo is the phone's flow even in a wide desktop window, where the real app would choose the desktop view.
  const browserView = deviceView(browserStorage, browserScreen);
  const view: Device['view'] = { get: () => 'phone', choose: (next) => browserView.choose(next), offer: () => null };

  return {
    env,
    device: { settings, builtInAppKey, storageKept: () => null, account, bank: browserBank(), view, site: SITE },
    storageBlocked: false,
  };
}
