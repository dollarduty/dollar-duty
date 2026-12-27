// One browser origin for the session tests: its localStorage, IndexedDB cache and Web Locks, shared by
// every tab, and each tab's own view of them, as src/adapters/browser wires the real ones.
import type { Env, Wake } from '../../src/engine/budget/session';
import { dayAt } from '../../src/engine/budget/model';
import { type BankImport, createBankImport } from '../../src/engine/bank';
import { createSettings, type Settings } from '../../src/engine/prefs';
import type { Account } from '../../src/engine/prefs/device';
import { type DeviceView, deviceView, type Screen } from '../../src/engine/prefs/view';
import { budgetKeys, phoneChoices } from '../../src/engine/budget/session/journal';
import { type KeyValue, scopedKeyValue } from '../../src/engine/kv';
import { type BrowseIO, type Entity, withSyncLock } from '../../src/engine/sync';
import { FakeLocks } from './fake-locks';

const PREFIX = 'dollar-duty.';
const SYNC_LOCK = 'dollar-duty-sync';

export class Origin {
  /** localStorage, with every key in full (the app's prefix included). */
  readonly data = new Map<string, string>();
  readonly cache = new Map<string, Entity[]>();
  readonly locks = new FakeLocks();
  private readonly listeners = new Set<{ tab: number; changed: (key: string) => void }>();
  private readonly wakers = new Set<(reason: Wake) => void>();
  private nextTab = 1;
  online = true;
  /** Whether the browser keeps this phone's storage: true granted, false refused, null not asked. */
  kept: boolean | null = null;
  /** The time on this origin's clock, in milliseconds: a test moves it to move the budget's clock. */
  now = 1_700_000_000_000;
  /** How many times a tab has asked the browser to keep the phone's storage (the budget's `durable`). */
  asks = 0;
  /** This phone's settings, read from and written to the origin's storage as the app does: every tab sees them. */
  readonly settings: Settings;
  /** The device the tests run on: a phone, unless a test says otherwise. */
  screen: Screen = { finePointer: false, width: 393, window: 393 };
  /** Which view this device gets, and the override, in the origin's storage. */
  readonly view: DeviceView;
  /** Import from Bank, in the origin's storage; a request to a bank fails. */
  readonly bank: BankImport;
  /** The choices the budget keeps on this phone (its device name and default accounts), in the origin's storage: every tab sees them. */
  readonly choices: ReturnType<typeof phoneChoices>;
  signedIn = true;
  /** Whether Dropbox ended this device’s session rather than the person signing out. */
  endedByDropbox = false;
  /** What a sign-in Dropbox has just sent the person back from does: completes it, fails, or there is none. */
  returning: 'none' | 'signed in' | Error = 'none';
  email = 'sam@example.com';
  signedOut = 0;
  signInWith: string[] = [];
  /** The phone's Dropbox account, as the shell holds it: sign-in, sign-out and the email, over this origin's state. */
  readonly account: Account = {
    signedIn: () => this.signedIn,
    accessEnded: () => this.endedByDropbox,
    signIn: async (appKey) => void this.signInWith.push(appKey),
    finishSignIn: async () => {
      if (this.returning instanceof Error) throw this.returning;
      if (this.returning === 'signed in') this.signedIn = true;
      return this.returning === 'signed in';
    },
    email: async () => (this.online ? this.email : Promise.reject(new Error('offline'))),
    signOut: () => {
      this.signedOut++;
      this.signedIn = false;
    },
    forgetBrowser: async () => undefined,
  };

  constructor(readonly folder: BrowseIO) {
    this.settings = createSettings(this.storageFor(0), { prefix: PREFIX, defaultAppKey: '' });
    this.view = deviceView(this.storageFor(0), () => this.screen);
    this.bank = createBankImport({
      store: this.storageFor(0),
      fetch: () => Promise.reject(new Error('no bank in a test')),
      clock: () => this.now,
    });
    this.choices = phoneChoices(scopedKeyValue(this.storageFor(0), PREFIX), budgetKeys().choices);
  }

  /**
   * The origin's localStorage as one tab sees it. A write tells the other tabs which key changed, as the browser's
   * `storage` event does; they are told only of keys under the app's prefix, by the name without it.
   */
  private storageFor(tab: number): KeyValue {
    const changed = (key: string) => {
      if (!key.startsWith(PREFIX)) return;
      for (const l of this.listeners) if (l.tab !== tab) l.changed(key.slice(PREFIX.length));
    };
    return {
      getItem: (k) => this.data.get(k) ?? null,
      setItem: (k, v) => {
        this.data.set(k, v);
        changed(k);
      },
      removeItem: (k) => {
        this.data.delete(k);
        changed(k);
      },
    };
  }

  /** A newly opened tab's environment; `folder` is how this tab reaches the budget folder. */
  tab(folder: BrowseIO = this.folder): Env & { close(): void } {
    const tab = this.nextTab++;
    const locks = this.locks.tab();
    const raw = this.storageFor(tab);
    const journal = scopedKeyValue(raw, PREFIX);
    return {
      journal: { ...journal, onOtherTab: (changed) => void this.listeners.add({ tab, changed }) },
      snapshot: {
        load: async (path) => this.cache.get(path) ?? null,
        save: async (path, entities) => void this.cache.set(path, entities),
      },
      folder,
      exclusive: (fn, onWaiting) => withSyncLock(SYNC_LOCK, fn, { locks, onWaiting }),
      clock: () => this.now,
      newId: () => crypto.randomUUID().toUpperCase(),
      durable: () => void this.asks++,
      network: {
        online: () => this.online,
        onWake: (wake) => void this.wakers.add(wake),
      },
      close: () => locks.close(),
    };
  }

  /** The phone comes back online, the app to the front, or a minute passes with it in sight. */
  wake(reason: Wake) {
    for (const w of this.wakers) w(reason);
  }
}

/** The month the origin's clock starts in: a desktop-side reader in a test passes it, so both readers agree on "now". */
export const ORIGIN_MONTH = dayAt(1_700_000_000_000).slice(0, 7);
