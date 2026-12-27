// What every part of a session shares: this phone's storage, each budget's entities and status, who is told of a change,
// and saving a record. The parts (side-files, edits, folders, making, open-budget) are handed one of these, so none of
// them needs another's insides.
import { dayAt } from '../../core/math';
import { createChanges } from './changes';
import { draftJournal } from './draft-journal';
import type { PhoneRecord } from './journal';
import { createPhoneStorage } from './phone-storage';
import { reason } from './problem';
import { createStatuses } from './statuses';
import { createSyncedCache } from './synced-cache';
import type { Env, Problem, Saved } from './types';

export type Desk = ReturnType<typeof createDesk>;

export function createDesk(host: Env) {
  // Everything of the session writes through the draft journal, so a draft holds all of it until it is kept.
  const drafts = draftJournal(host.journal);
  const env: Env = { ...host, journal: drafts.journal };
  const { emit, watch } = createChanges();
  const storage = createPhoneStorage(env);
  const { read, write, keepIfWork } = storage;
  // A sync that started before the phone forgot its budgets writes nothing back: this counts the forgets.
  let forgets = 0;
  const generation = () => forgets;
  const statuses = createStatuses(emit);
  const synced = createSyncedCache({
    snapshot: env.snapshot,
    lastSyncAt: (at) => read(at).lastSyncAt,
    generation,
    emit,
  });

  return {
    env,
    drafts,
    storage,
    statuses,
    synced,
    /** Tells the watchers that a budget's state changed, with the receipts of that change; `watch` adds one. */
    emit,
    watch,
    /** What this phone keeps of a budget. */
    read,
    write,
    generation,
    /** The phone forgot its budgets: every sync now running writes nothing back. */
    countForget: () => void forgets++,
    now: () => new Date(env.clock()).toISOString(),
    today: () => dayAt(env.clock()),
    /** Eight random hex digits, as desktop names a new data folder. */
    hex: () => env.newId().replaceAll('-', '').slice(0, 8),

    /** Refuses, with words for the person, what can't be done offline: `doing` begins the sentence ("Changing a target"). */
    needsConnection(doing: string) {
      if (!env.network.online()) throw new Error(`${doing} needs a connection to Dropbox.`);
    },

    /** Writes a budget's record; if the phone refuses (storage full), the old record stays and the status says the change was not saved. */
    // `save` is called straight after a synchronous `read(at)` in `change` / `undoOrRedo` (edits.ts), with no await between,
    // so within this tab the read-modify-write cannot be interrupted. Two tabs in separate processes can still pre-empt each
    // other between the `getItem` and this `setItem` (localStorage has no atomic compare-and-set), so one write could be
    // lost. That window is accepted: on an iPhone only one page runs in the foreground, so it needs a desktop browser with
    // two tabs saving and syncing in the same microsecond. See test/budget/two-tabs.test.ts.
    save(at: string, rec: PhoneRecord): Saved {
      try {
        write(at, rec);
        keepIfWork();
        return { saved: true };
      } catch (e) {
        const problem: Problem = { kind: 'not-saved', reason: reason(e) };
        statuses.set(at, { kind: 'error', problem });
        return { saved: false, problem };
      }
    },
  };
}
