// The new-transaction row at work: what is typed in it, which cell is open, and adding it.
import type { KeyboardEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { CardPayment } from '../../engine/budget/plan';
import type { Change } from '../../engine/budget/changes';
import { useDevice, useOpenBudget, useView } from '../data/context';
import { rememberAdd, type Reopen } from '../model/undone-add';
import { clearsOnEntry, needsCategory, nextEntryDate, oneTime } from '../../engine/edit';
import { paymentRow, addChange, blankRow, type NewRow, rowProblem, rowSplit, type SplitDraft } from '../model/register';
import { scheduleChange } from '../model/schedules';
import { enterBehavior } from '../model/register-options';
import type { Move } from '../kit';
import type { Field } from './cells';
import { useColumns } from './columns';
import { useHoldsEdit } from '../../views/view-offer';

/** A payment's Payee is the account it came from. */
const PAID_FROM = 'Pick the account you paid from, under Payee.';

export interface NewTransactionProps {
  accountId: string;
  all: boolean;
  keep: (c: Change) => boolean;
  onClose: () => void;
  /** A row added here and then undone, back with what was typed. */
  reopened?: Reopen;
  /** A payment to this card, to start with (Record payment). */
  payment?: CardPayment;
}

export function useNewTransaction({ accountId, all, keep, onClose, reopened, payment }: NewTransactionProps) {
  const view = useView();
  const open = useOpenBudget();
  const { settings } = useDevice();
  // Open, the row is not saved yet: the phone view waits until it is added or dropped (views/view-offer.ts).
  useHoldsEdit(true);
  /** A new transaction in a Cash account starts cleared, as on the phone. */
  const clears = (id: string) => clearsOnEntry(view.accounts.find((a) => a.id === id));
  const [row, setRow] = useState<NewRow>(
    () =>
      reopened?.row ??
      (payment ? paymentRow(payment, view.today, view.currency) : null) ??
      blankRow(accountId, view.today, clears(accountId)),
  );
  /** The row as it opened or was last reset, untouched: ⌘Z there undoes the transaction just added, not typing. */
  const untouched = useRef<NewRow>(row);
  /** The transaction this row last added, which ⌘Z in the untouched fresh row takes back. */
  const lastAdded = useRef<string | null>(null);
  const [editing, setEditing] = useState<Field | null>(payment ? (payment.from ? 'inflow' : 'payee') : 'date');
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const [adding, setAdding] = useState(false);
  /** Enter was pressed with "Save transaction on Enter": close this row once the save succeeds. */
  const closeAfterSave = useRef(false);
  const transferTo = row.payee && 'transferTo' in row.payee ? row.payee.transferTo : null;
  /** Still a payment into the card: another payee, or money out, is a transaction of its own. */
  const paying = !row.outflow.trim() && (!row.payee || transferTo !== null);
  const hasCategory = needsCategory(row.accountId, transferTo, view);
  // The register's columns (columns.ts): no Memo when it is turned off or the window is narrow.
  const columns = useColumns();
  const { check, memo } = columns;
  /** The row's cells in Tab order; a transfer within the budget has no category. */
  const orderOf = (r: NewRow): Field[] => [
    ...(all ? ['account' as const] : []),
    'date',
    ...(check ? ['checkNumber' as const] : []),
    'payee',
    ...(needsCategory(r.accountId, r.payee && 'transferTo' in r.payee ? r.payee.transferTo : null, view)
      ? ['category' as const]
      : []),
    ...(memo ? ['memo' as const] : []),
    'outflow',
    'inflow',
  ];
  const order = orderOf(row);
  const account = (id: string) => view.accounts.find((a) => a.id === id)?.name ?? '';
  const payeeText = !row.payee
    ? ''
    : 'transferTo' in row.payee
      ? `Transfer : ${account(row.payee.transferTo)}`
      : row.payee.payee.name;
  const categoryText = view.categories.find((c) => c.id === row.categoryId)?.name ?? '';
  const split = rowSplit(row, view.currency);
  /** The lines after an edit; none left is no split. */
  const setLines = (next: (d: SplitDraft) => SplitDraft) =>
    setRow((r) => {
      const d = rowSplit(r, view.currency);
      if (!d) return r;
      const lines = next(d).lines;
      return { ...r, lines: lines.length ? lines : null };
    });

  /** Whether a row dated ahead may wait for its day as a one-time schedule, and whether that is what Enter does. */
  const once = oneTime(row.date, view.today, view.rules);
  /** What the button pressed asked for, kept while the category question is up; null for Enter, which takes the default. */
  const asSchedule = useRef<boolean | null>(null);

  /** Adds the row, asking first when the budget needs a category and none is picked (as the phone asks). */
  const add = (anyway = false, at: HTMLElement | null = null): boolean => {
    // A payment with no account picked would be saved as plain money in.
    const why = payment && !row.payee ? PAID_FROM : rowProblem(row, view);
    if (why) {
      setProblem(why);
      return false;
    }
    const scheduled = once !== 'no' && (asSchedule.current ?? once === 'default');
    const made = scheduled ? scheduleChange(row, 'Once', view) : addChange(row, view);
    if (!made) return false;
    if (made.uncategorized && !anyway) {
      setAsking(at ?? document.querySelector<HTMLElement>('[data-new-row]'));
      return false;
    }
    const before = open.view().history[0]?.id;
    if (keep(made.change)) {
      const entry = open.view().history[0]?.id;
      if (entry && entry !== before) {
        rememberAdd(entry, { row: { ...row, categoryGuess: null }, page: all ? 'all' : accountId });
        lastAdded.current = entry;
      }
      // A payment is one transaction: its row closes rather than starting another.
      if (payment) {
        onClose();
        return true;
      }
      const fresh = blankRow(row.accountId, nextEntryDate(row.date, view.today, view.rules), clears(row.accountId));
      untouched.current = fresh;
      setRow(fresh);
      setProblem('');
      setEditing('date');
      return true;
    }
    return false;
  };

  /** Enter adds the row; with "Save transaction on Enter" it then closes the new row instead of starting another. */
  const enter = () => {
    asSchedule.current = null;
    closeAfterSave.current = enterBehavior(settings.prefs.get().saveOnEnter) === 'save';
    setAdding(true);
  };

  /** The buttons add the row and start another. */
  const press = (schedule: boolean) => {
    closeAfterSave.current = false;
    asSchedule.current = schedule;
    add();
  };

  /** After a cell: Tab moves across, Enter adds the transaction. */
  const after = (from: Field, move: Move, next: NewRow) => {
    setRow(next);
    if (move === 'next' || move === 'prev') {
      const next2 = orderOf(next);
      setEditing(next2[next2.indexOf(from) + (move === 'next' ? 1 : -1)] ?? from);
    } else if (move === 'down' || move === 'up') {
      setEditing(null);
      enter();
    } else setEditing((e) => (e === from ? null : e));
  };
  const cancel = () => setEditing(null);
  /** Keeps the keyboard on the cell being edited once its editor goes, so the next key still reaches the row. */
  const keepPlace = (r: Element | null = document.querySelector('[data-new-row]')) => {
    const td = r?.querySelector<HTMLElement>(':scope > td.edit');
    if (td) requestAnimationFrame(() => td.focus());
  };
  // Escape closes the open cell (or its list), as on a saved row; with none open it cancels the new row. The editors
  // stop the key once they've used it, so it is seen on the way down too.
  const escapes = {
    onKeyDownCapture: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key === 'Escape') keepPlace(e.currentTarget);
    },
    onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    },
  };
  // Enter adds the row as just typed, once the state holds it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per Enter, with the row it left
  useEffect(() => {
    if (!adding) return;
    setAdding(false);
    if (add() && closeAfterSave.current) {
      closeAfterSave.current = false;
      onClose();
    }
  }, [adding]);

  // ⌘Z in the fresh row, before anything is typed, undoes the transaction it just added (which reopens it here, App.tsx);
  // ⌘⇧Z in a reopened row still as it came back redoes it, closing the draft. Once typed in, the keys are the field's own.
  const onUndoKey = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z' || row !== untouched.current) return;
    const entry = e.shiftKey ? (reopened && row === reopened.row ? reopened.entry : null) : lastAdded.current;
    if (!entry || open.view().history.find((h) => h.id === entry)?.undone !== e.shiftKey) return;
    e.preventDefault();
    if (!e.shiftKey) lastAdded.current = null;
    open.undoOrRedo(entry);
  };

  return {
    row,
    setRow,
    split,
    setLines,
    discardSplit: () => setRow((r) => ({ ...r, lines: null })),
    columns,
    editing,
    setEditing,
    /** Whether the row has this cell to type in. */
    has: (field: Field) => order.includes(field),
    after,
    cancel,
    keepPlace,
    clears,
    transferTo,
    hasCategory,
    accountName: account(row.accountId),
    payeeText,
    categoryText,
    problem,
    /** A payment into the card still being typed: what to pay is suggested. */
    hint: paying && once === 'no' ? payment : undefined,
    once,
    enter,
    press,
    save: () => {
      closeAfterSave.current = false;
      add();
    },
    /** The question before adding a row with no category: what it is asked beside, null while it isn't. */
    asking,
    addAnyway: () => {
      setAsking(null);
      if (add(true) && closeAfterSave.current) {
        closeAfterSave.current = false;
        onClose();
      }
    },
    dontAdd: () => setAsking(null),
    escapes,
    onUndoKey,
  };
}

export type NewTransactionState = ReturnType<typeof useNewTransaction>;
