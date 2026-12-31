// What this phone keeps for the budget it is working on, read and written through a storage it is handed: the
// budget's records (each a log and what the last sync said), this browser's device in each budget, and what
// earlier versions of this app left behind. No clock, no browser, no state of its own: the session builds
// these over the origin's localStorage.
import { emptyLog, type Log } from '../changes';
import type { WaitingLinePayees } from '../view';
import type { WaitingSettings } from './kept-settings';
import type { Rules } from '../../core/math';
import type { Entries, Reached } from '../../sync';
import { type KeyValue, readJSON as readFrom } from '../../kv';

/** The part of localStorage the store uses. */
export type StorageLike = KeyValue;

/** What this phone keeps for one budget. */
export interface PhoneRecord {
  log: Log;
  /** Acts the last sync set aside, so each is told about once. */
  told: string[];
  /** Losing stamps already told, so a change that lost to desktop is said once. */
  toldLosses: string[];
  lastAccountId: string | null;
  lastSyncAt: number | null;
  /** Whose rules the budget's numbers follow, as its dollar-duty.json said at the last sync; absent is YNAB 4's. */
  rules?: Rules;
  /** Every device's targets, merged, as the budget's targets files said at the last sync or this phone last wrote them. */
  targets?: Entries;
  /** Every device's custom views, merged, as the budget's views files said at the last sync or this phone last wrote them. */
  views?: Entries;
  /** Every device's loan details, merged, as the budget's loans files said at the last sync or this phone last wrote them. */
  loans?: Entries;
  /** Every device's payee settings, merged, as the budget's payees files said at the last sync or this phone last wrote them. */
  payees?: Entries;
  /** Every device's flag names, merged, as the budget's flags files said at the last sync or this phone last wrote them. */
  flags?: Entries;
  /** Every device's payees of split lines, merged, the same way. */
  lines?: Entries;
  /** Those chosen here and not in the budget's files yet (`lines` has them already): the next sync writes them. */
  linesWaiting?: WaitingLinePayees;
  /** Every device's number formats, merged, as the budget's formats files said at the last sync or this phone last wrote them. */
  formats?: Entries;
  /**
   * Which schedules only remind, merged, as the budget's schedules files said at the last sync or this phone last wrote them.
   * Absent until they were read once: whether a due schedule may be entered isn't known before.
   */
  schedules?: Entries;
  /** Every device's kept settings, merged, as the budget's settings files said at the last sync or this phone last wrote them. */
  settings?: Entries;
  /** Settings chosen here and not in the budget's files yet: the next sync writes them. */
  settingsWaiting?: WaitingSettings;
  devices: import('./types').LetterUsage | null;
  /**
   * This browser's own full file of the budget (send.ts), when it keeps one: when it backed the budget up before the
   * first one, when it last wrote one or found it had nothing to write, and when it last cleaned up old diffs after one.
   */
  fullFile?: { backedUpAt: number | null; writtenAt: number | null; cleanedAt?: number | null };
  /** What a later version keeps here too: a tab of it can share this storage, so it is written back as it was. */
  [later: string]: unknown;
}

/** The keys the budget keeps in its journal: which budget is open, this browser's devices, each budget's record, and the choices. */
export function budgetKeys() {
  return {
    open: 'open',
    devices: 'devices',
    phones: 'phones',
    phone: (path: string) => `phone:${path}`,
    choices: 'choices',
  };
}

/** The choices this phone keeps: the name it is listed under in YNAB 4, and each budget's default account. */
export interface PhoneChoices {
  /** Name written to this device's .ydevice file (friendlyName). YNAB 4 never displays it. */
  deviceName: string;
  /** The account a new transaction starts in, for each budget by its path; a budget not listed follows the one used last. */
  defaultAccounts: Record<string, string>;
}

/**
 * The choices kept under `keyName` in the journal, read as JSON; the defaults where none are kept. A choice the phone
 * cannot save (storage full) lasts until the page closes.
 */
export function phoneChoices(
  journal: KeyValue,
  keyName: string,
): { get(): PhoneChoices; set(patch: Partial<PhoneChoices>): void } {
  const get = (): PhoneChoices => ({
    deviceName: 'iPhone (web)',
    defaultAccounts: {},
    ...readFrom<Partial<PhoneChoices>>(journal, keyName, {}),
  });
  return {
    get,
    set(patch) {
      try {
        journal.setItem(keyName, JSON.stringify({ ...get(), ...patch }));
      } catch {
        // Storage is full or blocked; the choice lasts until the page closes.
      }
    },
  };
}

/**
 * The default-account map with `account` set for `budget`, or cleared for it when `account` is null. The other budgets keep
 * theirs; the map given is not changed.
 */
export function withDefaultAccount(
  defaults: Record<string, string>,
  budget: string,
  account: string | null,
): Record<string, string> {
  const next = { ...defaults };
  if (account === null) delete next[budget];
  else next[budget] = account;
  return next;
}

/**
 * Whether this phone keeps anything worth protecting: a budget open, or a change record waiting to upload
 * (every record is listed in the phones key when it is written). False when the storage cannot be read.
 */
export function holdsWork(storage: StorageLike): boolean {
  const key = budgetKeys();
  try {
    return !!storage.getItem(key.open) || readFrom<string[]>(storage, key.phones, []).length > 0;
  } catch {
    return false;
  }
}

export function phoneRecordStore(storage: StorageLike, key: ReturnType<typeof budgetKeys>) {
  /** The JSON kept at `k`; `fallback` when there is none or it cannot be read. */
  const readJSON = <T>(k: string, fallback: T): T => readFrom(storage, k, fallback);
  /** Throws when the phone refuses the write (storage full): the caller says so. */
  const writeJSON = (k: string, value: unknown) => storage.setItem(k, JSON.stringify(value));
  const read = (at: string): PhoneRecord => {
    const kept = readJSON<Partial<PhoneRecord>>(key.phone(at), {});
    return {
      told: [],
      toldLosses: [],
      lastAccountId: null,
      lastSyncAt: null,
      devices: null,
      ...kept,
      log: kept.log ?? emptyLog(),
    };
  };
  const write = (at: string, rec: PhoneRecord) => {
    const phones = readJSON<string[]>(key.phones, []);
    if (!phones.includes(at)) writeJSON(key.phones, [...phones, at]);
    const { log, told, toldLosses, lastAccountId, lastSyncAt, devices, ...later } = rec;
    writeJSON(key.phone(at), { log, told, toldLosses, lastAccountId, lastSyncAt, devices, ...later });
  };
  return { readJSON, writeJSON, read, write };
}

/** What the journal keeps of a budget's device. */
export interface KnownDevice {
  deviceGUID?: string;
  shortDeviceId?: string;
  /** The GUID this browser registers under if its device is not known yet. */
  joining?: string;
  /** The claim this browser holds on the device it took back (sync/adopt.ts); none for one it registered. */
  claim?: number;
  /** How far the device's own changes had reached the folder at the last sync: an older folder is not written to (sync/exchange.ts). */
  reached?: Reached;
  /** The person chose that this browser is a new device, so it registers without asking. */
  isNew?: boolean;
}

/** The device identity of each budget, kept under `keyName` in the journal. `newGUID` makes a fresh registration GUID. */
export function deviceIdentity(journal: KeyValue, keyName: string, newGUID: () => string) {
  const readAll = () => readFrom<Record<string, KnownDevice>>(journal, keyName, {});
  const writeAll = (all: Record<string, KnownDevice>) => journal.setItem(keyName, JSON.stringify(all));
  return {
    /** The letter this browser is in `at`; '' before the first sync. */
    shortDeviceId: (at: string): string => (at && readAll()[at]?.shortDeviceId) || '',
    /** The GUID this browser is in `at`, or null before the first sync. */
    deviceGUID: (at: string): string | null => readAll()[at]?.deviceGUID ?? null,
    /** The GUID to register under in `at`: the one kept from an earlier try, or a new one, kept before it is used. */
    joining(at: string): string {
      const known = readAll()[at] ?? {};
      if (known.joining) return known.joining;
      const guid = newGUID();
      writeAll({ ...readAll(), [at]: { ...known, joining: guid } });
      return guid;
    },
    /**
     * Records the device a sync found this browser to be in `at`, the claim it holds on it when the sync says (it may have
     * taken an idle one over), and how far its changes reached.
     */
    remember(
      at: string,
      device: { deviceGUID: string; shortDeviceId: string },
      held?: number,
      reached?: Reached,
    ): void {
      const known = readAll()[at] ?? {};
      const claim = held ?? (known.deviceGUID === device.deviceGUID ? known.claim : undefined);
      writeAll({
        ...readAll(),
        [at]: {
          deviceGUID: device.deviceGUID,
          shortDeviceId: device.shortDeviceId,
          ...(claim ? { claim } : {}),
          ...(reached && { reached }),
        },
      });
    },
    /** The claim this browser holds on its device in `at`, if it took the device back. */
    claim: (at: string): number | undefined => readAll()[at]?.claim,
    /** How far its device's changes had reached the folder at the last sync of `at`; none before one that kept it. */
    reached: (at: string): Reached | undefined => readAll()[at]?.reached,
    /** Whether a browser with no device in `at` must ask the person before it registers. */
    asks: (at: string): boolean => !readAll()[at]?.deviceGUID && !readAll()[at]?.isNew,
    /** This browser is the device it took back in `at`. */
    adopt(at: string, device: { deviceGUID: string; shortDeviceId: string; claim: number }): void {
      writeAll({
        ...readAll(),
        [at]: { deviceGUID: device.deviceGUID, shortDeviceId: device.shortDeviceId, claim: device.claim },
      });
    },
    /** The person chose that this browser is a new device in `at`; it registers on the next sync. */
    registerNew(at: string): void {
      const { joining } = readAll()[at] ?? {};
      writeAll({ ...readAll(), [at]: { ...(joining ? { joining } : {}), isNew: true } });
    },
    /** Another browser took this one's device in `at`: it registers as a new device on the next sync. */
    replaced(at: string): void {
      writeAll({ ...readAll(), [at]: { isNew: true } });
    },
    /** The budget at `from` is at `to` now (renamed): this browser is the same device in it. */
    move(from: string, to: string): void {
      const { [from]: known, ...rest } = readAll();
      writeAll(known ? { ...rest, [to]: known } : rest);
    },
    /** The budget at `at` is gone (deleted): nothing is kept of this browser in it. */
    forget(at: string): void {
      const { [at]: _, ...rest } = readAll();
      writeAll(rest);
    },
  };
}

/** The device identity of the budgets this browser keeps. */
export type DeviceIdentity = ReturnType<typeof deviceIdentity>;

/** The budget's own key names: the earlier versions' records live under the same names. */
const key = budgetKeys();

/** Top-level keys the first version kept. None is written by this version. */
export const EARLIER_KEYS = ['queue', 'budgets', 'edits', 'notes', 'history', 'sent', 'letters', 'lists'];

const OUTBOX_KINDS = ['transactions', 'budgets', 'edits', 'notes'];

/** How many changes an outbox holds: the first version's queue is a list of transactions; the second's is one object. */
function unsentIn(queue: unknown): number {
  if (Array.isArray(queue)) return queue.length;
  if (!queue || typeof queue !== 'object') return 0;
  return OUTBOX_KINDS.reduce(
    (n, kind) =>
      n +
      (Array.isArray((queue as Record<string, unknown>)[kind])
        ? ((queue as Record<string, unknown>)[kind] as unknown[]).length
        : 0),
    0,
  );
}

/** The budgets whose records this phone may hold: those listed, and the one open (its record may predate the list). */
function budgetPaths(journal: KeyValue): string[] {
  const open = journal.getItem(key.open);
  return [...new Set([...readFrom<string[]>(journal, key.phones, []), ...(open ? [open] : [])])];
}

/** The phone records that carry an outbox (a "queue") from an earlier version. */
function recordsWithOutbox(journal: KeyValue): { path: string; record: Record<string, unknown> }[] {
  return budgetPaths(journal).flatMap((path) => {
    const record = readFrom<Record<string, unknown> | null>(journal, key.phone(path), null);
    return record && 'queue' in record ? [{ path, record }] : [];
  });
}

/** How many changes an earlier version kept on this phone and never sent. Zero when there are none. */
export function earlierUnsent(journal: KeyValue): number {
  const top =
    unsentIn(readFrom<unknown>(journal, 'queue', null)) +
    ['budgets', 'edits', 'notes'].reduce((n, k) => n + unsentIn(readFrom<unknown>(journal, k, null)), 0);
  return recordsWithOutbox(journal).reduce((n, { record }) => n + unsentIn(record.queue), top);
}

/**
 * Removes what earlier versions kept. A phone record that held nothing else is removed with its outbox; a record that
 * this version has since written keeps its log, and loses only the old outbox and history.
 */
export function clearEarlier(journal: KeyValue): void {
  for (const k of EARLIER_KEYS) journal.removeItem(k);
  for (const path of budgetPaths(journal)) {
    const record = readFrom<Record<string, unknown> | null>(journal, key.phone(path), null);
    if (!record || !('queue' in record || 'history' in record)) continue;
    if (!('log' in record)) journal.removeItem(key.phone(path));
    else {
      const { queue: _q, history: _h, ...log } = record;
      journal.setItem(key.phone(path), JSON.stringify(log));
    }
  }
  const listed = readFrom<string[]>(journal, key.phones, []);
  const kept = listed.filter((path) => journal.getItem(key.phone(path)) !== null);
  if (kept.length === listed.length) return;
  if (kept.length) journal.setItem(key.phones, JSON.stringify(kept));
  else journal.removeItem(key.phones);
}
