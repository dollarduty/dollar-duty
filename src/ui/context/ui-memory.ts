// What the screens remember for the session, so a screen that opens again comes back as it was left. One per app.
import type { Choice } from '../../engine/budget/session';
import type { Place } from '../../engine/prefs/place';
import type { SavedEntryDraft } from './saved-entry';

export function createUiMemory() {
  return {
    /** The month picked in each budget when the budget tab was last left. */
    pickedMonth: new Map<string, string>(),
    /** The account row left open in each budget's accounts tab. */
    openAccount: new Map<string, string | null>(),
    /** The budgets the picker last listed, and for which account's email. */
    budgets: null as { email: string; choices: Choice[] } | null,
    /** Whether the entry sheet has already opened itself once in this session. */
    openedToEntry: false,
    /** Each saved transaction's draft by its history entry, for the toast's Undo to reopen the sheet with (open-to-entry.ts). */
    savedEntryDrafts: new Map<string, SavedEntryDraft>(),
    /** When the app last went out of sight (ms), for opening the entry sheet on a return after a while away. */
    hiddenAt: null as number | null,
    /** The categories Activity is narrowed to in each budget (category ids, or the filter's TRANSFERS). */
    activityCategories: new Map<string, Set<string>>(),
    /** Where Activity was left in each budget: how far down, and how many older rows were read to get there. */
    activityPlace: new Map<string, { top: number; count: number }>(),
    /** How far down each tab's list was left, by budget and list (`${path}|budget`, `${path}|accounts`, `${path}|account:${id}`). */
    scrollPlace: new Map<string, number>(),
    /** The swipe row left open on the accounts tab: one row is open at a time. */
    openRow: null as HTMLElement | null,
    /** The tab on show, and the budget it shows: with the month and account above, where the person is (here). */
    tab: 'budget' as Place['page'],
    shownPath: null as string | null,
    /** The place the desktop view sent (?at=…), for the first budget that opens; taken once (arrive). */
    arrival: null as Place | null,
  };
}

/** Where the phone is, for the link to the desktop view (engine/prefs/place.ts): its tab, month and open account. */
export function here(memory: UiMemory): Place {
  const path = memory.shownPath ?? '';
  if (memory.tab === 'budget') {
    const month = memory.pickedMonth.get(path);
    return month ? { page: 'budget', month } : { page: 'budget' };
  }
  if (memory.tab === 'accounts') {
    const account = memory.openAccount.get(path);
    return account ? { page: 'accounts', account } : { page: 'accounts' };
  }
  return { page: memory.tab };
}

/**
 * The place the desktop sent, given to the budget at `path` as it opens: its month and open account become what the
 * tabs remember, and its tab is the one the phone opens on (returned). Taken once: a budget opened later starts afresh.
 */
export function arrive(memory: UiMemory, path: string): Place['page'] {
  const place = memory.arrival;
  memory.arrival = null;
  if (!place) return memory.tab;
  if (place.page === 'budget' && place.month) memory.pickedMonth.set(path, place.month);
  if (place.page === 'accounts' && place.account) memory.openAccount.set(path, place.account);
  memory.tab = place.page;
  return place.page;
}
export type UiMemory = ReturnType<typeof createUiMemory>;
