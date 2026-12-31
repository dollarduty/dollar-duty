// What this browser gives the app: the budget's environment wired to localStorage, IndexedDB, Web Locks, the network and
// Dropbox (the client every host shares, src/adapters/dropbox), and the settings and look kept on this phone. `createEnv()` is the
// one place that chooses between this and the in-memory demo. src/main.tsx makes the budgets from the Env through
// createBudgets, and the shell hands the device to the screens. The command line (src/adapters/node) is the other host, with its own
// Env over the same Dropbox client.
import { createSettings } from '../../engine/prefs';
import type { Device } from '../../engine/prefs/device';
import { browserScreen, deviceView } from '../../engine/prefs/view';
import { scopedKeyValue } from '../../engine/kv';
import type { Phone } from './phone';
import type { Env, Journal } from '../../engine/budget/session';
import { browserBank } from './bank';
import { DEFAULT_APP_KEY, DEMO, SELF_HOST, SITE, STORAGE_PREFIX, builtInAppKey } from './config';
import { createDemoEnv } from './demo';
import {
  accessEnded,
  accountEmail,
  completeSignIn,
  dropboxFolder,
  idbKept,
  isSignedIn,
  signOut,
  startSignIn,
} from './dropbox';
import { createServerClient } from './server';
import { DATABASES, idbStore } from './idb';
import { keptStorage, requestPersistence } from './persist';
import { createPhoneStorage } from './storage';
import { wipeBrowser } from './wipe';
import { type Entity, type LockManagerLike, withSyncLock } from '../../engine/sync';

export { builtInAppKey, STORAGE_PREFIX } from './config';
export { signOut } from './dropbox';
export { createPhoneStorage, type PhoneStorage } from './storage';
export {
  localStorageUsable,
  missingBrowserFeatures,
  renderUnsupportedBrowser,
  type MissingFeature,
  unsupportedBrowserHtml,
} from './support';

/** The environment this page runs: the demo's when the page was opened with `?demo`, else the browser's. */
export function createEnv(): Phone {
  return DEMO ? createDemoEnv() : createBrowserEnv();
}

/** Each budget's entities between launches, in IndexedDB. Where it can't be used (a private window), nothing is kept. */
function entitySnapshot(): Env['snapshot'] {
  const run = idbStore(() => globalThis.indexedDB, DATABASES.budgets, 'budgets');
  return {
    load: async (path) => ((await run('readonly', (s) => s.get(path))) as Entity[] | undefined) ?? null,
    save: async (path, entities) => void (await run('readwrite', (s) => s.put(entities, path))),
  };
}

// Whether there is a window at all; localStorage itself is read through the guarded store below, which also catches a
// browser that blocks site data (SecurityError) and keeps this module safe to load before the support check.
const inBrowser = typeof window !== 'undefined';

/** This origin's localStorage, or an in-memory store where the browser blocks it. */
const phoneStorage = createPhoneStorage();

/** The budget's name for the Web Lock that one sync holds across every tab. */
const SYNC_LOCK = 'dollar-duty-sync';

/**
 * This browser's environment for the budget. Nothing is built when this file loads. The Dropbox folder is made first,
 * so one that fails to build leaves nothing opened. Outside a browser (a test that only renders a screen) there is no
 * storage and nothing to listen to: the budget is simply empty.
 */
export function createBrowserEnv(): Phone {
  // The self-hosted build's budgets are on the server that served this page; every other build's are in Dropbox.
  const server = SELF_HOST
    ? createServerClient({
        keys: phoneStorage,
        store: idbKept(),
        name: globalThis.location?.host ?? '',
        // The phone's page sends a computer on to the desktop (index.html), as after any sign-in.
        arrive: () => location.replace(SITE.phone.app),
      })
    : null;
  const folder = server?.folder ?? dropboxFolder();
  const settings = createSettings(phoneStorage, { prefix: STORAGE_PREFIX, defaultAppKey: DEFAULT_APP_KEY });
  const scoped = scopedKeyValue(phoneStorage, STORAGE_PREFIX);
  // The budget's keys, under this app's prefix. Every change of a key of this app is passed on; the budget keeps its own.
  const onOtherTab: Journal['onOtherTab'] = (changed) =>
    inBrowser &&
    addEventListener(
      'storage',
      (e) => e.key?.startsWith(STORAGE_PREFIX) && changed(e.key.slice(STORAGE_PREFIX.length)),
    );
  /** How often a page in sight wakes the budget to ask whether it is time to sync (pull.ts PULL_EVERY_MS). */
  const WAKE_TICK_MS = 60_000;
  const env: Env = {
    journal: { ...scoped, onOtherTab },
    snapshot: entitySnapshot(),
    folder,
    exclusive: (fn, onWaiting) =>
      withSyncLock(SYNC_LOCK, fn, { locks: globalThis.navigator?.locks as LockManagerLike | undefined, onWaiting }),
    clock: Date.now,
    newId: () => crypto.randomUUID().toUpperCase(),
    durable: () => void requestPersistence(),
    network: {
      online: () => globalThis.navigator?.onLine ?? false,
      onWake: (wake) => {
        if (!inBrowser) return;
        const inSight = () => document.visibilityState === 'visible';
        addEventListener('online', () => wake('online'));
        document.addEventListener('visibilitychange', () => inSight() && wake('visible'));
        // An installed window brought back from behind another app stays 'visible' throughout: its focus says it came back.
        addEventListener('focus', () => inSight() && wake('visible'));
        // Each minute in sight, a tick; the budget decides whether it syncs (engine/budget/session/pull.ts).
        setInterval(() => inSight() && wake('tick'), WAKE_TICK_MS);
      },
    },
  };
  const account: Device['account'] = {
    signedIn: isSignedIn,
    accessEnded,
    // The key is kept on this phone before the browser is left for Dropbox, so coming back finds it.
    signIn: (appKey) => {
      settings.prefs.set({ appKey });
      return startSignIn(appKey);
    },
    finishSignIn: completeSignIn,
    email: accountEmail,
    signOut,
    ...server?.account,
    forgetBrowser: () => wipeBrowser(),
  };
  // Outside a browser there is no screen to read: the phone, as a device with no pointer would get (browserScreen).
  const view = deviceView(phoneStorage, browserScreen);
  return {
    env,
    device: { settings, builtInAppKey, storageKept: keptStorage, account, bank: browserBank(), view, site: SITE },
    get storageBlocked() {
      return phoneStorage.blocked;
    },
  };
}
