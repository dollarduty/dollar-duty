// The entry sheet's work: the form and its steps, what Save asks first, and closing. The parts of the sheet (entry-*.tsx)
// each take what this returns.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Autofill, type Change, DESKTOP_AUTOFILL } from '../../../engine/budget/changes';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import type { CardPayment } from '../../../engine/budget/plan';
import type { Draft, Frequency, Scheduled, Transaction } from '../../../engine/budget/model';
import {
  asksReconciled,
  clearsOnEntry,
  movesAccount,
  oneTime,
  onPad,
  saveSchedule,
  saveTransaction,
  typedSum,
} from '../../../engine/edit';
import { problemWords } from '../../../engine/words/problem';
import { applyTillKey, type IosNavStack, type IosSheet, primeKeyboard, useElementEvent } from '../../kit';
import {
  deriveEntry,
  draftOf,
  type EntryAction,
  type EntryForm,
  entryReducer,
  initialForm,
  type Lists,
  opensSearchPage,
  type Page,
  paymentForm,
  prefillSuggestedPayee,
  settlePad,
} from './entry-form';
import type { FlagNaming } from './flag-names-page';
import type { SavedEntryDraft } from './open-to-entry';

export interface EntryProps {
  lists: Lists &
    Pick<BudgetView, 'months' | 'newTransactionAccount' | 'today'> &
    Partial<Pick<BudgetView, 'rules' | 'scheduleReminders'>>;
  /** Start with this account, e.g. when adding from an account's page. */
  accountId?: string | null;
  /** Start a new transaction in this category, e.g. when adding from a category's menu. */
  categoryId?: string;
  /** The date a new transaction opens on; today when not given. An existing transaction keeps its own date. */
  startDate?: string;
  /** Change this transaction, or this scheduled one, as its account's register shows it, instead of adding one. */
  editing?: Transaction | Scheduled | null;
  /** The values just entered for a saved transaction, reopening after its Undo (null when opening afresh). */
  draft?: Draft | null;
  /** With `draft`: how often it was to come, when it was a new scheduled transaction. */
  repeat?: Frequency | null;
  /** A payment to a card to start a new transaction with (Record Payment). */
  payment?: CardPayment | null;
  /** What picking a payee fills in. */
  autofill?: Autofill;
  /** The change to keep: the new transaction, the edit, or the delete, with the draft when it is a transaction's save. Saved closes the sheet; refused keeps it open with a reason. */
  onSave: (change: Change, saved?: SavedEntryDraft) => Saved;
  /** What the flags are called, and how to change it; without it they go by their colours. */
  flags?: FlagNaming;
  /** The sheet has finished closing; remove it. */
  onClose: () => void;
}

/** A question Save asks before it goes on. */
type Question = 'noCategory' | 'reconciled' | 'move';

export function useEntry({
  lists,
  accountId: startAccount,
  categoryId: startCategory,
  startDate,
  editing,
  draft: startingDraft,
  repeat: startingRepeat,
  payment,
  autofill = DESKTOP_AUTOFILL,
  onSave,
  onClose,
}: EntryProps) {
  const original = editing ?? undefined;
  const schedule = original && 'frequency' in original ? (original as Scheduled) : undefined;
  // Another account can be picked for a transaction being edited, which moves it there on Save, as desktop's Move to account.
  // Not for a transfer (each side is its own account), a split with a transfer line, or a schedule: those keep Move to Account.
  const picksAccount = Boolean(
    original &&
      !schedule &&
      !original.transferAccountId &&
      !original.splitLine &&
      !original.lines?.some((l) => l.transfer),
  );
  const startIn = () => {
    const c = startCategory ? lists.categories.find((x) => x.id === startCategory) : undefined;
    return c ? { id: c.id, income: Boolean(c.income) } : undefined;
  };
  const firstAccount = () =>
    payment?.from ??
    (startAccount && lists.accounts.some((a) => a.id === startAccount) ? startAccount : lists.newTransactionAccount);
  // The whole form is one value, changed only by the steps in entry-form.ts.
  // Closing the pad settles a typed sum, as '=' would (settlePad).
  const settle = (text: string) =>
    applyTillKey(text, '=', lists.currency.digits, (t) => typedSum(t, onPad(lists.currency)));
  const [form, rawDispatch] = useReducer(
    (f: EntryForm, a: EntryAction) => settlePad(f, entryReducer(f, a), settle),
    undefined,
    () => {
      const form = initialForm(
        editing,
        firstAccount(),
        lists.today,
        startDate ?? lists.today,
        clearsOnEntry(lists.accounts.find((a) => a.id === firstAccount())),
        startIn(),
        startingDraft,
        startingRepeat,
        lists.currency,
      );
      // A sheet reopened after Undo keeps exactly what was entered; only a fresh new transaction gets the suggested payee.
      if (payment) return paymentForm(form, payment);
      return editing || startingDraft ? form : prefillSuggestedPayee(form, lists, autofill, lists.payeeSuggestion);
    },
  );
  const {
    kind,
    toAccountId,
    amountText,
    payee,
    categoryId,
    accountId,
    date,
    memo,
    checkNumber,
    cleared,
    flag,
    repeat,
    lines,
  } = form;

  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  // A tap that opens a page to type into brings the keyboard up with the tap (see kit/keyboard.ts); every other step is the reducer's.
  const dispatch = (a: EntryAction) => {
    if (opensSearchPage(a)) primeKeyboard(sheet.current);
    rawDispatch(a);
  };
  const done = useRef(false);
  // Why the last Save was refused (storage full): the sheet stays open and says so, so the typed values are not lost.
  const [saveFailure, setSaveFailure] = useState('');
  /** The account a reconciled transaction is about to move to, asked first: by Move to Account, or by saving it with another account picked. */
  const [moveReconciled, setMoveReconciled] = useState<{ to: string; saving: boolean } | null>(null);
  useElementEvent(sheet, 'closed', () => {
    if (done.current) return;
    done.current = true;
    onClose();
  });
  // The stack says which page was left; drop it (and anything above it).
  useElementEvent<{ page: HTMLElement }>(nav, 'pop', ({ page }) =>
    dispatch({ type: 'popped', page: page.dataset.page as Page }),
  );
  const dismiss = () => sheet.current?.close();
  // Closing with something typed asks first; an untouched form just closes.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const entered = JSON.stringify([
    kind,
    toAccountId,
    amountText,
    payee,
    categoryId,
    accountId,
    date,
    memo,
    checkNumber,
    cleared,
    flag,
    repeat,
    lines,
  ]);
  const untouched = useRef(entered);
  const unsaved = useRef(false);
  unsaved.current = entered !== untouched.current && !done.current;
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const ask = (e: Event) => {
      if (!unsaved.current) return;
      e.preventDefault();
      setConfirmDiscard(true);
    };
    el.addEventListener('dismiss', ask);
    return () => el.removeEventListener('dismiss', ask);
  }, []);
  const push = (page: Page) => dispatch({ type: 'push', page });
  /** Back to the form after picking something, with the push animation reversed. */
  const back = () => nav.current?.pop();

  const derived = deriveEntry(form, lists);
  /** Whether a new transaction on `day` may wait for it as a one-time schedule; one already saved keeps what it is. */
  const onceOn = (day: string) => (original ? undefined : oneTime(day, lists.today, lists.rules));
  const once = onceOn(date) ?? 'no';

  // Category balances for the month of the transaction, to show while picking.
  const balances = useMemo(() => {
    const m = lists.months.find((x) => x.month === date.slice(0, 7)) ?? lists.months.at(-1);
    return m?.categories ?? {};
  }, [lists.months, date]);

  /** The questions Save has asked and been told to go on past, so each is asked once and none skips another. */
  const answered = useRef(new Set<Question>());
  const save = (answer?: Question) => {
    if (!derived.valid) return;
    if (answer) answered.current.add(answer);
    else answered.current.clear();
    const ok = (q: Question) => answered.current.has(q);
    if (derived.missingCategory && !ok('noCategory')) return dispatch({ type: 'confirmNoCategory', open: true });
    const draft = draftOf(form, derived);
    const moving = movesAccount(draft, original);
    if (moving && original?.reconciled && !ok('move')) return setMoveReconciled({ to: draft.accountId, saving: true });
    // Desktop warns before changing a reconciled transaction's amount or date.
    if (
      !ok('reconciled') &&
      asksReconciled(original, moving && original ? { ...draft, accountId: original.accountId } : draft, lists.currency)
    )
      return dispatch({ type: 'confirmReconciled', open: true });
    const saved = !schedule
      ? { draft, editing: original && !('frequency' in original) ? original : null, repeat }
      : undefined;
    keep(
      schedule
        ? saveSchedule(draft, repeat ?? schedule.frequency, schedule)
        : !original && repeat
          ? saveSchedule(draft, repeat)
          : saveTransaction(draft, original),
      saved,
    );
  };
  /** Saves a change and closes the sheet; a refusal (storage full) keeps it open, saying why. */
  const keep = (change: Change, saved?: SavedEntryDraft) => {
    const result = onSave(change, saved);
    if (result.saved) dismiss();
    else setSaveFailure(problemWords(result.problem));
  };

  return {
    lists,
    payment,
    autofill,
    /** The transaction being changed, and the same as a schedule when it is one. */
    original,
    schedule,
    picksAccount,
    form,
    derived,
    balances,
    onceOn,
    once,
    dispatch,
    push,
    back,
    save,
    keep,
    dismiss,
    sheet,
    nav,
    saveFailure,
    setSaveFailure,
    confirmDiscard,
    setConfirmDiscard,
    moveReconciled,
    setMoveReconciled,
  };
}

export type Entry = ReturnType<typeof useEntry>;
