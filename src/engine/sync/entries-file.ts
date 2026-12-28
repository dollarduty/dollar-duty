// Data YNAB 4 has no place for, kept beside a budget and never in YNAB 4's own files, as entries by id: targets by category,
// custom views by view, and the other kinds in KINDS. A new kind is one more line there. YNAB 4 desktop reads only the folders inside a budget's folder,
// as rules-file.ts relies on too, so it never sees these, and a restore on desktop
// (a new data folder) keeps them.
//
// One file per device and kind, `dollar-duty.<kind>.<deviceGUID>.json`, which only that device writes, so two devices
// editing at once never overwrite each other. Each file holds every entry its device knew when it wrote, so a lost file
// loses nothing another holds. A reader merges them entry by entry: the newest stamp wins, a tie going to the larger
// device id. A device stamps an edit after every stamp it has seen, so a later edit wins even on a clock that is behind.
// A removed entry stays as `value: null`, so the removal reaches every device.
//
// What an entry holds is the engine's business; here it is a value carried as it is.

import { join, type SyncIO } from './io';

/** One entry as last set: `value` null once removed. `stamp` is an ISO time; `by` the device that set it. */
export interface Entry {
  value: unknown;
  stamp: string;
  by: string;
}

export type Entries = Record<string, Entry>;

/** What the files say. `unknown`: a version this build doesn't know (a later version wrote it). */
export type ReadEntries = { entries: Entries } | { unknown: number };

/** The kinds of data kept this way: the version of its files, and what they hold as said in an error about them. */
export const KINDS = {
  /** New YNAB's targets, by category (core/targets.ts). */
  targets: { version: 1, noun: 'targets' },
  /** New YNAB's Views, named sets of categories to list, by view (budget/plan/custom-views.ts). */
  views: { version: 1, noun: 'views' },
  /** A loan's interest rate, minimum payment and escrow, by account (core/loans.ts). */
  loans: { version: 1, noun: 'loan details' },
  /** How a payee's category is filled in, by payee, where it isn't the category last used (budget/model/payee-modes.ts). */
  payees: { version: 1, noun: 'payee settings' },
  /** What the person calls each flag, by its colour (core/flag-names.ts). */
  flags: { version: 1, noun: 'flag names' },
  /** The payee a split's line has of its own, by the line (budget/view/line-payees.ts). */
  lines: { version: 1, noun: 'split payees' },
  /** How the budget writes money, where YNAB 4 can't, by the currencyLocale it was chosen with (core/number-look.ts). */
  formats: { version: 1, noun: 'number formats' },
  /** Which schedules only remind, by schedule (budget/view/reminders.ts). */
  schedules: { version: 1, noun: 'schedule settings' },
  /** How a person works with the budget, by setting (budget/session/kept-settings.ts). */
  settings: { version: 1, noun: 'settings' },
} as const satisfies Record<string, { version: number; noun: string }>;

/** A kind's name: the middle part of its files' names, and the key their entries sit under. */
export type EntriesKind = keyof typeof KINDS;

/** Files a later version of the app wrote, which this one can't read: what the person is told. */
export const laterVersion = (kind: EntriesKind): string =>
  `This budget’s ${KINDS[kind].noun} were saved by a later version of Dollar Duty. Reload the app to update it.`;

const PREFIX = 'dollar-duty.';
const SUFFIX = '.json';

/** The file `device` writes its entries of `kind` to, at the budget folder's top level. */
export const entriesFileName = (kind: EntriesKind, device: string): string => `${PREFIX}${kind}.${device}${SUFFIX}`;

const newer = (a: Entry, b: Entry): boolean => (a.stamp === b.stamp ? a.by > b.by : a.stamp > b.stamp);

function isEntry(e: unknown): e is Entry {
  if (!e || typeof e !== 'object') return false;
  const { stamp, by } = e as Record<string, unknown>;
  return 'value' in e && typeof stamp === 'string' && typeof by === 'string';
}

/** Every device's entries of `kind`, merged. A file that isn't ours to read is an error, never a silent default. */
export async function readEntries(io: SyncIO, budgetPath: string, kind: EntriesKind): Promise<ReadEntries> {
  const prefix = `${PREFIX}${kind}.`;
  const names = (await io.list(budgetPath)).filter((n) => n.startsWith(prefix) && n.endsWith(SUFFIX)).sort();
  const merged: Entries = {};
  for (const name of names) {
    let data: unknown;
    try {
      data = JSON.parse(await io.read(join(budgetPath, name)));
    } catch {
      throw new Error(`${name} in this budget isn’t JSON.`);
    }
    const file = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
    if (file.version !== KINDS[kind].version)
      return { unknown: typeof file.version === 'number' ? file.version : Number.NaN };
    const held = file[kind] && typeof file[kind] === 'object' ? (file[kind] as Record<string, unknown>) : {};
    for (const [id, e] of Object.entries(held)) {
      if (!isEntry(e)) continue;
      const had = merged[id];
      if (!had || newer(e, had)) merged[id] = { value: e.value, stamp: e.stamp, by: e.by };
    }
  }
  return { entries: merged };
}

/** One millisecond after `stamp`, as an ISO time. */
const after = (stamp: string): string => new Date(Date.parse(stamp) + 1).toISOString();

/**
 * Sets (or with `null`, removes) the entries in `changes` and writes `device`'s file of `kind` with every entry now known.
 * `now` is the device's clock, as an ISO time. Returns the merged entries as written.
 */
export async function writeEntries(
  io: SyncIO,
  budgetPath: string,
  kind: EntriesKind,
  device: string,
  changes: Record<string, unknown>,
  now: string,
): Promise<Entries> {
  const read = await readEntries(io, budgetPath, kind);
  if ('unknown' in read) throw new Error(laterVersion(kind));
  const merged = { ...read.entries };
  const latest = Object.values(merged).reduce((m, e) => (e.stamp > m ? e.stamp : m), '');
  const stamp = latest && latest >= now ? after(latest) : now;
  for (const [id, value] of Object.entries(changes)) merged[id] = { value, stamp, by: device };
  const name = entriesFileName(kind, device);
  const path = join(budgetPath, name);
  const text = `${JSON.stringify({ version: KINDS[kind].version, [kind]: merged }, null, '\t')}\n`;
  if ((await io.list(budgetPath)).includes(name)) await io.write(path, text);
  else await io.create(path, text);
  return merged;
}
