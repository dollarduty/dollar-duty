import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CardPayment } from '../../../engine/budget/plan';
import type { Draft, FlagNames, Frequency, Scheduled, Transaction } from '../../../engine/budget/model';
import { nextEntryDate } from '../../../engine/edit';
import { Dock, tap } from '../../kit';
import { useDevice, useOpenBudget, useUiMemory } from '../../context';
import { EntrySheet } from './entry';
import { ENTRY_CHOICES, rememberedDate } from './entry-choices';
import { anySheetOpen, opensOnReturn } from './open-to-entry';

/**
 * The New or Edit Transaction sheet, or a scheduled transaction's, saving what it is given to the budget. It shows the
 * budget as it was when the sheet opened and keeps showing it until the sheet has finished closing, so what its own
 * save changes behind it never redraws the sheet while it slides away.
 */
export function TransactionSheet({
  accountId,
  categoryId,
  editing,
  draft,
  repeat,
  payment,
  onClose,
}: {
  accountId?: string | null;
  categoryId?: string;
  editing?: Transaction | Scheduled | null;
  draft?: Draft | null;
  repeat?: Frequency | null;
  /** A payment to a card, to start with (Record Payment). */
  payment?: CardPayment | null;
  onClose: () => void;
}) {
  const budget = useOpenBudget();
  const { settings } = useDevice();
  const memory = useUiMemory();
  const [lists] = useState(budget.view);
  // The sheet's remembered choice: the date of the last new transaction saved on this phone, if that was only moments
  // ago (entry-choices.ts), else today; a day ahead only where it wouldn't schedule the next one unasked.
  const [choices] = useState(() => settings.section(ENTRY_CHOICES.name, ENTRY_CHOICES.defaults));
  const [startDate] = useState(() =>
    nextEntryDate(rememberedDate(choices.get(), lists.today, Date.now()), lists.today, lists.rules),
  );
  // The names as they are now, unlike the rest: changed from the sheet, they show in it.
  const [names, setNames] = useState(lists.flagNames);
  const flags = {
    names,
    save: async (to: FlagNames) => {
      await budget.setFlagNames(to);
      setNames(budget.view().flagNames);
    },
  };
  return (
    <EntrySheet
      lists={lists}
      accountId={accountId}
      categoryId={categoryId}
      startDate={startDate}
      editing={editing}
      draft={draft}
      repeat={repeat}
      payment={payment}
      autofill={settings.prefs.get().autofill}
      onSave={(change, saved) => {
        const before = budget.view().history[0]?.id;
        const result = budget.change(change);
        const entry = budget.view().history[0]?.id;
        if (result.saved && saved && entry && entry !== before) memory.savedEntryDrafts.set(entry, saved);
        if (result.saved && 'add' in change) choices.set({ lastDate: change.add.date, savedAt: Date.now() });
        if (result.saved && settings.prefs.get().haptics) tap();
        return result;
      }}
      flags={flags}
      onClose={onClose}
    />
  );
}

/**
 * The "+ Transaction" button and the sheet it opens, which starts in `accountId` when that is one of the budget's. The
 * button sits in the dock when there is one, and floats where it is rendered when there is not.
 */
export function AddTransaction({ accountId }: { accountId?: string | null }) {
  const { settings } = useDevice();
  const memory = useUiMemory();
  const [open, setOpen] = useState(false);
  // "Open to New Transaction": once per launch, as soon as there is a budget to enter into.
  useEffect(() => {
    if (memory.openedToEntry || !settings.prefs.get().openToEntry) return;
    memory.openedToEntry = true;
    setOpen(true);
  }, []);
  // And on coming back to the app after a while away (open-to-entry.ts), unless a sheet is already up.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        memory.hiddenAt = Date.now();
        return;
      }
      const back = {
        on: settings.prefs.get().openToEntry,
        hiddenAt: memory.hiddenAt,
        now: Date.now(),
        sheetOpen: anySheetOpen(document),
      };
      memory.hiddenAt = null;
      if (opensOnReturn(back)) setOpen(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const dock = useContext(Dock);
  const button = (
    <button
      type="button"
      className="add-fab"
      aria-label="Add Transaction"
      onTouchStart={() => {}}
      onClick={() => setOpen(true)}
    >
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
        <path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </button>
  );
  return (
    <>
      {dock ? createPortal(button, dock) : button}
      {open && <TransactionSheet accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}
