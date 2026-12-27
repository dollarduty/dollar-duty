// The settings kept on this phone and the look it shows. Each setting is kept with the same JSON the app has always
// saved, under a key the prefix makes, and the look under a key the first-paint script in index.html reads. The store
// needs only a key-value port (localStorage in the browser, a Map in tests), so it knows nothing of Dropbox or the budget.

import { type KeyValue, readJSON } from '../kv';
import { SHARED_SETTINGS, type Shared, type SharedName } from './shared';

/** Settings kept on this phone. Those shared.ts names are kept with the budget too; the rest are written nowhere else. */
export interface Prefs {
  /** The Dropbox app key: the one built in, else the one typed when connecting. */
  appKey: string;
  haptics: boolean;
  /** The number pads' + − × ÷ = keys. Off, a pad has digits, Delete and Done only. */
  mathKeys: boolean;
  /** Open the new-transaction sheet as soon as the budget is showing. */
  openToEntry: boolean;
  /** What picking a payee fills in, as desktop's Payee Settings boxes choose it on each computer. */
  autofill: { category: boolean; memo: boolean; amount: boolean };
  /** Desktop's register: Enter saves the transaction and closes the new row instead of adding another. */
  saveOnEnter: boolean;
  /** Desktop's register: clear the selected rows after a change is saved. */
  deselectOnSave: boolean;
}

/** The look of the app: light, dark, or whatever the phone is set to. */
export type Appearance = 'system' | 'light' | 'dark';

export interface Settings {
  prefs: { get(): Prefs; set(patch: Partial<Prefs>): void };
  appearance: { get(): Appearance; set(choice: Appearance): void; subscribe(listener: () => void): () => void };
  /** The settings kept with the budget (shared.ts), as this device has them. */
  shared: {
    get(): Shared;
    /** Takes the budget's values, by name, into this device's; a name or value this version doesn't know is ignored. */
    adopt(held: Record<string, unknown>): void;
    /** Called with what a choice made here changed, never with what was adopted. */
    onChosen(listener: (changed: Partial<Shared>) => void): () => void;
    /** Called when the budget's values were adopted, for a screen that shows one to read it again. */
    onAdopted(listener: () => void): () => void;
  };
  /**
   * A group of settings one screen keeps for itself. The store knows only its name and its defaults; what the values
   * mean is the screen's own.
   */
  section<T extends object>(name: string, defaults: T): { get(): T; set(next: T): void };
}

/** The look's key, not under the prefix: the first-paint script in index.html reads it before anything else runs. */
export const APPEARANCE_KEY = 'dollar-duty.appearance';

export interface SettingsOptions {
  /** Keys this store writes start with this: the real app's or the demo's. */
  prefix: string;
  /** The app key a phone starts with: the one built in, or '' when none is. */
  defaultAppKey: string;
}

/** What a phone starts with, before anything is chosen. */
export function defaultPrefs(defaultAppKey: string): Prefs {
  return {
    appKey: defaultAppKey,
    haptics: true,
    mathKeys: false,
    openToEntry: false,
    autofill: { category: true, memo: false, amount: false },
    saveOnEnter: false,
    deselectOnSave: false,
  };
}

function parseAppearance(raw: string | null): Appearance {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

/** The settings and the look, kept in `storage`. A tab's store reads `storage` on each call and keeps the look it last set. */
export function createSettings(storage: KeyValue, { prefix, defaultAppKey }: SettingsOptions): Settings {
  const KEY = `${prefix}settings`;
  const defaults = defaultPrefs(defaultAppKey);
  const listeners = new Set<() => void>();
  // The choice in memory, the one source of truth once read: it survives a failed save (private mode).
  let current: Appearance | undefined;

  const getPrefs = (): Prefs => {
    const stored = readJSON<Record<string, unknown> | null>(storage, KEY, null) ?? {};
    // Only the settings this version knows are read; a field an earlier version left is ignored, and dropped on the next save.
    const saved = Object.fromEntries(
      Object.keys(defaults)
        .filter((k) => k in stored)
        .map((k) => [k, stored[k]]),
    ) as Partial<Prefs>;
    return { ...defaults, ...saved };
  };

  // The progress bars are kept in the Budget tab's section, so its key is read and written here beside the prefs.
  const TAB_KEY = `${prefix}budget-tab`;
  const tab = () => readJSON<Record<string, unknown> | null>(storage, TAB_KEY, null) ?? {};
  const chosen = new Set<(changed: Partial<Shared>) => void>();
  const adopted = new Set<() => void>();
  const shared = (): Shared => {
    const { autofill, saveOnEnter, deselectOnSave, mathKeys } = getPrefs();
    const bars = tab().bars ?? true;
    return {
      'autofill.category': autofill.category,
      'autofill.memo': autofill.memo,
      'autofill.amount': autofill.amount,
      saveOnEnter,
      deselectOnSave,
      mathKeys,
      bars: bars === true,
    };
  };
  /** Runs a write and tells of the shared settings it changed. */
  const choosing = (write: () => void) => {
    const before = shared();
    write();
    const after = shared();
    const changed = Object.fromEntries(
      SHARED_SETTINGS.filter((k) => after[k] !== before[k]).map((k) => [k, after[k]]),
    ) as Partial<Shared>;
    if (Object.keys(changed).length) for (const listener of chosen) listener(changed);
  };
  const listen = <T>(to: Set<T>, listener: T) => {
    to.add(listener);
    return () => void to.delete(listener);
  };

  return {
    shared: {
      get: shared,
      adopt(held) {
        const now = shared();
        const next = { ...now };
        for (const k of SHARED_SETTINGS as readonly SharedName[]) if (typeof held[k] === 'boolean') next[k] = held[k];
        const { bars, saveOnEnter, deselectOnSave, mathKeys } = next;
        const autofill = {
          category: next['autofill.category'],
          memo: next['autofill.memo'],
          amount: next['autofill.amount'],
        };
        try {
          if (JSON.stringify(next) !== JSON.stringify(now))
            storage.setItem(KEY, JSON.stringify({ ...getPrefs(), autofill, saveOnEnter, deselectOnSave, mathKeys }));
          if (bars !== now.bars) storage.setItem(TAB_KEY, JSON.stringify({ ...tab(), bars }));
        } catch {
          // Storage is full or blocked; this device goes on with its own.
        }
        for (const listener of adopted) listener();
      },
      onChosen: (listener) => listen(chosen, listener),
      onAdopted: (listener) => listen(adopted, listener),
    },
    prefs: {
      get: getPrefs,
      set(patch: Partial<Prefs>) {
        choosing(() => {
          try {
            storage.setItem(KEY, JSON.stringify({ ...getPrefs(), ...patch }));
          } catch {
            // Storage is full or blocked; the setting lasts until the page closes.
          }
        });
      },
    },
    section<T extends object>(name: string, defaults: T) {
      const sectionKey = `${prefix}${name}`;
      return {
        get(): T {
          const stored = readJSON<Record<string, unknown> | null>(storage, sectionKey, null);
          if (!stored || typeof stored !== 'object') return defaults;
          // Only the keys the defaults name are read; anything else saved is dropped on the next save.
          const saved = Object.fromEntries(
            Object.keys(defaults)
              .filter((k) => k in stored)
              .map((k) => [k, stored[k]]),
          );
          return { ...defaults, ...saved } as T;
        },
        set(next: T) {
          choosing(() => {
            try {
              storage.setItem(sectionKey, JSON.stringify(next));
            } catch {
              // Storage is full or blocked; the choice lasts until the page closes.
            }
          });
        },
      };
    },
    appearance: {
      get(): Appearance {
        if (current === undefined) {
          try {
            current = parseAppearance(storage.getItem(APPEARANCE_KEY));
          } catch {
            current = 'system';
          }
        }
        return current;
      },
      set(choice: Appearance) {
        try {
          if (choice === 'system') storage.removeItem(APPEARANCE_KEY);
          else storage.setItem(APPEARANCE_KEY, choice);
        } catch {
          // Private mode: the choice lasts until the page closes.
        }
        current = choice;
        for (const listener of listeners) listener();
      },
      subscribe(listener: () => void): () => void {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
  };
}
