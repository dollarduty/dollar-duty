// Dollar Duty as a phone runs it, for the harness and the desktop probes: the app's own budget (src/engine/budget) on a
// budget folder on this Mac's disk, through the same public door the screens use. Nothing here reaches inside
// the app: changes go in as the screens make them, and what landed is read back from the folder.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Change } from '../../src/engine/budget/changes';
import type { Env } from '../../src/engine/budget/session';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { scopedKeyValue } from '../../src/engine/kv';
import { budgetKeys, deviceIdentity, phoneChoices } from '../../src/engine/budget/session/journal';
import {
  type BrowseIO,
  type Knowledge,
  type LockManagerLike,
  openFolder,
  type SyncIO,
  withSyncLock,
} from '../../src/engine/sync';
import { nodeIO } from './node-io';

/** One lock per name in this process, like the browser's Web Locks within one origin. */
export function processLocks(): LockManagerLike {
  const held = new Map<string, Promise<unknown>>();
  const request = async (name: string, a: unknown, b?: unknown): Promise<unknown> => {
    const options = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean };
    const callback = (typeof a === 'function' ? a : b) as (lock: unknown) => Promise<unknown>;
    if (options.ifAvailable && held.has(name)) return callback(null);
    while (held.has(name)) await held.get(name)!.catch(() => undefined);
    const run = callback({});
    held.set(name, run);
    try {
      return await run;
    } finally {
      held.delete(name);
    }
  };
  return { request } as LockManagerLike;
}

export interface PhoneOptions {
  /** How the phone reaches the folder; the disk by default. */
  folder?: BrowseIO;
  /** The phone's storage (its localStorage). Tabs of one phone share it; another phone has its own. */
  storage?: Map<string, string>;
  /** Keeps the storage in this file, so a later run of a probe is the same phone. */
  storageFile?: string;
  /** Tabs of one phone share its locks; a tab with locks of its own is a tab of a browser without Web Locks across tabs. */
  locks?: LockManagerLike;
  /** How YNAB 4 lists the phone under Devices. */
  name?: string;
  /** The phone's clock; this Mac's by default. */
  clock?: () => number;
  /** The ids it makes for what it creates; a seeded one makes a golden replay the same run twice. */
  newId?: () => string;
  /** Whether it keeps a full file of its own in the folder (Env.fullFiles); off unless DD_PHONE_FULL_FILES=1. */
  fullFiles?: boolean;
  /** Whether it registers as a digit (Env.digitIds); off unless DD_PHONE_DIGIT_IDS=1. */
  digitIds?: boolean;
  /** Whether it then cleans up old diffs (Env.cleanUpDiffs); off unless DD_PHONE_CLEANUP=1. */
  cleanUpDiffs?: boolean;
}

/** What a phone needs from its browser, on this Mac. */
export function nodeEnv(o: PhoneOptions = {}): Env {
  const storage = o.storage ?? new Map<string, string>(o.storageFile ? Object.entries(readJSON(o.storageFile)) : []);
  const keep = () => o.storageFile && writeFileSync(o.storageFile, JSON.stringify(Object.fromEntries(storage)));
  const cache = new Map<string, unknown[]>();
  const kv = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storage.set(k, v);
      keep();
    },
    removeItem: (k: string) => {
      storage.delete(k);
      keep();
    },
  };
  const journal = scopedKeyValue(kv, 'dollar-duty.');
  // The probe's phone names itself and has no default account.
  phoneChoices(journal, budgetKeys().choices).set({ deviceName: o.name ?? 'Probe phone' });
  const locks = o.locks ?? processLocks();
  return {
    journal: { ...journal, onOtherTab: () => undefined },
    snapshot: {
      load: async (path) => (cache.get(path) as never) ?? null,
      save: async (path, entities) => void cache.set(path, entities),
    },
    folder: o.folder ?? nodeIO,
    exclusive: (fn, onWaiting) => withSyncLock('dollar-duty-sync', fn, { locks, onWaiting }),
    clock: o.clock ?? Date.now,
    newId: o.newId ?? (() => crypto.randomUUID().toUpperCase()),
    durable: () => undefined,
    network: { online: () => true, onWake: () => undefined },
    fullFiles: () => o.fullFiles ?? process.env.DD_PHONE_FULL_FILES === '1',
    digitIds: () => o.digitIds ?? process.env.DD_PHONE_DIGIT_IDS === '1',
    cleanUpDiffs: () => o.cleanUpDiffs ?? process.env.DD_PHONE_CLEANUP === '1',
  };
}

function readJSON(file: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export interface Phone {
  budget: Budget;
  /** Makes the changes as the screens do, then syncs; throws if the sync failed. */
  send(...changes: Change[]): Promise<void>;
  /** The phone's letter and GUID in the budget, as its device file has them. */
  device(): Promise<{ letter: string; guid: string }>;
}

/** A phone with the budget at `path` open, synced once (which registers it the first time). */
export async function openPhone(path: string, o: PhoneOptions = {}): Promise<Phone> {
  const env = nodeEnv(o);
  // A probe is a new browser with storage of its own, and the app now asks a browser that finds this app's devices in
  // the budget which one it is (choose-device, src/engine/sync/exchange.ts). It is none of them: say so, so it registers
  // as a new device as it always has. A probe whose storage file is kept already knows its device.
  const devices = deviceIdentity(env.journal, budgetKeys().devices, env.newId);
  if (!devices.deviceGUID(path)) devices.registerNew(path);
  const budget = createBudget(env);
  const sync = async () => {
    await budget.sync();
    const { status } = budget.view();
    if (status.kind === 'error') throw new Error(`Dollar Duty could not sync: ${JSON.stringify(status.problem)}`);
  };
  budget.open(path);
  await sync();
  return {
    budget,
    async send(...changes) {
      for (const c of changes) budget.change(c);
      await sync();
    },
    async device() {
      const letter = budget.view().device;
      const row = (await openFolder(o.folder ?? nodeIO, path, { as: 'phone' })).devices.find(
        (d) => d.letter === letter,
      );
      if (!row) throw new Error(`No device file for letter ${letter}`);
      return { letter, guid: row.guid };
    },
  };
}

/** A new transaction as the entry sheet makes it. */
export function spend(
  accountId: string,
  memo: string,
  o: { amount?: number; date?: string; categoryId?: string | null; payee?: string } = {},
): Change {
  return {
    add: {
      accountId,
      transferAccountId: null,
      date: o.date ?? '2026-10-15',
      amount: o.amount ?? -10,
      payee: o.payee ? { id: null, name: o.payee } : null,
      categoryId: o.categoryId ?? null,
      memo,
      cleared: false,
      flag: null,
    },
  };
}

/**
 * Whether `knowledge` covers the diff file `name`, read the way desktop reads diff names:
 * "<start vector>_<writer's own end element>.ydiff", the end being the start with that element raised.
 * Spelled out here rather than taken from the sync, so a probe does not judge Dollar Duty by Dollar Duty's reading.
 */
export function covers(knowledge: Knowledge | null, name: string): boolean {
  const [start, own] = name.replace(/\.ydiff$/i, '').split('_');
  const [letter, counter] = own.split('-');
  if (!knowledge || knowledge.get(letter.trim()) < (parseInt(counter, 10) || 0)) return false;
  return start.split(',').every((e) => {
    const [d, n] = e.split('-');
    return knowledge.get(d.trim()) >= (parseInt(n, 10) || 0);
  });
}

/** The diff files a device has published, oldest first. */
export async function diffsOf(path: string, guid: string, io: SyncIO = nodeIO): Promise<string[]> {
  const { dataPath } = await openFolder(io, path, { as: 'phone' });
  return (await io.list(`${dataPath}/${guid}`)).filter((f) => f.endsWith('.ydiff')).sort();
}
