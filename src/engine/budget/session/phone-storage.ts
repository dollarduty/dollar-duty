// What this phone keeps of its budgets in the tab's storage: each budget's record, the budget left open, this phone's
// device identity and choices. Nothing here syncs; the sync part reads and writes the records through it.
import type { Env } from './types';
import { budgetKeys, deviceIdentity, holdsWork, phoneChoices, phoneRecordStore } from './journal';
import { waitingIn } from '../view';

export function createPhoneStorage(env: Env) {
  const key = budgetKeys();
  const { readJSON, read, write } = phoneRecordStore(env.journal, key);
  /** Asks the browser to keep the storage when this phone holds work worth keeping: a budget open, or a change waiting. */
  const keepIfWork = () => {
    if (holdsWork(env.journal)) env.durable();
  };
  /**
   * How many changes wait in a budget's record. The screens ask on every redraw (the view's snapshot), so the count is
   * kept by the record's text and the record is parsed again only when it changed: parsing a real budget's record on each
   * redraw cost ~200ms an edit (audit P1-2, 2026-11-29).
   */
  const counted = new Map<string, { text: string; waiting: number }>();
  const waitingOf = (at: string) => {
    const text = env.journal.getItem(key.phone(at)) ?? '';
    const kept = counted.get(at);
    if (kept && kept.text === text) return kept.waiting;
    const waiting = waitingIn(read(at).log);
    counted.set(at, { text, waiting });
    return waiting;
  };
  /** The budgets on this phone with something waiting to upload. */
  const waitingAt = () => readJSON<string[]>(key.phones, []).filter((p) => waitingOf(p) > 0);
  const devices = deviceIdentity(env.journal, key.devices, env.newId);
  const choices = phoneChoices(env.journal, key.choices);

  return {
    key,
    read,
    write,
    keepIfWork,
    waitingAt,
    waitingOf,
    devices,
    choices,
    /** The budget left open, or '' when none is. */
    openPath: () => env.journal.getItem(key.open) ?? '',
    setOpenPath: (at: string) => env.journal.setItem(key.open, at),
    /** The record's text as kept, for the screens that show it raw. */
    recordText: (at: string) => env.journal.getItem(key.phone(at)) ?? '',
    /**
     * The budget at `from` is at `to` now (renamed): its record, this browser's device in it, its default account and, if
     * it was left open, the open budget go with it. The record at `from` is removed last: a sync of `from` that runs
     * after this stops before it writes (upload.ts), and the folder it would write to is gone.
     */
    moveBudget(from: string, to: string) {
      const text = env.journal.getItem(key.phone(from));
      if (text !== null) env.journal.setItem(key.phone(to), text);
      const phones = readJSON<string[]>(key.phones, []);
      env.journal.setItem(key.phones, JSON.stringify([...new Set(phones.map((p) => (p === from ? to : p)))]));
      devices.move(from, to);
      const { defaultAccounts } = choices.get();
      if (from in defaultAccounts) {
        const { [from]: account, ...rest } = defaultAccounts;
        choices.set({ defaultAccounts: { ...rest, [to]: account } });
      }
      if (env.journal.getItem(key.open) === from) env.journal.setItem(key.open, to);
      env.journal.removeItem(key.phone(from));
    },
    /** The budget at `at` is gone (deleted): nothing of it is kept, and none is left open if it was. */
    dropBudget(at: string) {
      env.journal.setItem(key.phones, JSON.stringify(readJSON<string[]>(key.phones, []).filter((p) => p !== at)));
      devices.forget(at);
      const { [at]: _, ...rest } = choices.get().defaultAccounts;
      choices.set({ defaultAccounts: rest });
      if (env.journal.getItem(key.open) === at) env.journal.removeItem(key.open);
      env.journal.removeItem(key.phone(at));
    },
    /** Removes every budget's record and the budget left open. */
    forgetRecords() {
      for (const p of readJSON<string[]>(key.phones, [])) env.journal.removeItem(key.phone(p));
      env.journal.removeItem(key.phones);
      env.journal.removeItem(key.open);
    },
  };
}

export type PhoneStorage = ReturnType<typeof createPhoneStorage>;
