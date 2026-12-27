// Schedules that only remind, as Actual's do unless they are set to add their transaction by themselves
// (loot-core/src/server/schedules/app.ts, advanceSchedulesService: only one with posts_transaction is posted; any other
// stays due until the person posts or skips it, or a payment of it comes in). YNAB 4 and new YNAB enter every schedule on
// its day, so the choice is offered only in a budget that has it: one imported from Actual. It is kept beside the budget
// (sync/entries-file.ts), and a budget without it enters its schedules as desktop does.
import type { Entries } from '../../sync';

/** The entry an import from Actual leaves, whatever its schedules: this budget's schedules can be set to only remind. */
const OFFERED_KEY = 'offered';

export interface Reminders {
  /** Whether the budget offers the choice. */
  offered: boolean;
  /** The schedules that only remind, by id. */
  ids: ReadonlySet<string>;
}

/** The choices in effect. A removed entry, or one this version can't read, is a schedule entered on its day. */
export function liveReminders(entries: Entries | undefined): Reminders {
  const ids = new Set<string>();
  let offered = false;
  for (const [id, { value }] of Object.entries(entries ?? {})) {
    if (id === OFFERED_KEY) offered = value === true;
    else if (value && typeof value === 'object' && (value as Record<string, unknown>).enter === 'remind') ids.add(id);
  }
  return { offered, ids };
}

/** What the file holds for a schedule: `remind`, or with false, entered on its day, which has no entry. */
export const reminderEntry = (id: string, remind: boolean): Record<string, unknown> => ({
  [id]: remind ? { enter: 'remind' } : null,
});

/** What the file starts with, for a budget imported with `ids` as its reminders. */
export const importedReminders = (ids: readonly string[]): Record<string, unknown> =>
  Object.assign({ [OFFERED_KEY]: true }, ...ids.map((id) => reminderEntry(id, true)));

/** The setting's name, on phone and desktop, and what it means. */
export const REMINDER_WORDS = {
  title: 'Enter automatically',
  off: 'Off, it stays due until you enter or skip it. YNAB4 on a computer still enters it on its day.',
  mark: 'Reminder',
} as const;
