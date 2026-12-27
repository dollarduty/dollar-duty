// Typing into a register row: one cell at a time, Tab across, Enter down a column. Each cell is one change
// (engine/edit), but a split's lines are held until they add up to its amount, and a reconciled transaction asks first.
import { type HTMLAttributes, type Ref, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import { SPLIT, type Transaction } from '../../engine/budget/model';
import { type CellEdit, cellChange, editable } from '../../engine/edit';
import { useHoldsEdit } from '../../views/view-offer';
import { useViewNow, useViewPart } from '../data/context';
import {
  addLine,
  balanced,
  distribute,
  lineEdit,
  removeLine,
  type SplitDraft,
  splitChange,
  startSplit,
} from '../model/register';
import type { Move } from '../kit';
import { type Field, openBelow } from './cells';
import { useColumns } from './columns';

/** One cell of the row, as this redraw has it. */
export interface RowCell {
  /** What its `td` needs to be opened by a click, Enter or F2, and to be found by the cursor. */
  td: HTMLAttributes<HTMLTableCellElement> & { ref: Ref<HTMLTableCellElement>; 'data-field'?: Field };
  /** It is being typed into: draw its editor. */
  open: boolean;
  /** The text last typed isn't one the cell takes. */
  invalid: boolean;
  /** Ends typing with an edit, and moves on; null is text the cell can't take, and false says it stays open. */
  save: (edit: CellEdit | null, move: Move) => boolean;
  /** Ends typing with nothing changed, and moves on. */
  leave: (move: Move) => void;
  /** Ends typing with nothing changed, and stays. */
  cancel: () => void;
}

/** What a row draws while it is worked: its cells, and the amount and split lines as typed so far. */
export function useRowEditing(t: Transaction, keep: (c: Change) => boolean) {
  const viewNow = useViewNow();
  const { currency, ...can } = useViewPart((view) => ({ currency: view.currency, ...editable(t, view) }));
  const { check, memo } = useColumns();
  const [editing, setEditing] = useState<Field | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [asking, setAsking] = useState<{ edit: CellEdit | { split: SplitDraft }; at: HTMLElement } | null>(null);
  const [draft, setDraft] = useState<SplitDraft | null>(null);
  // A split that doesn't add up yet is not saved: the phone view waits for it (views/view-offer.ts).
  useHoldsEdit(draft !== null);
  // In the order the columns are drawn, YNAB's: Date, Check, Payee, Category, Memo, Outflow, Inflow.
  const order: Field[] = [
    ...(can.date ? ['date' as const] : []),
    ...(check ? ['checkNumber' as const] : []),
    ...(can.payee ? ['payee' as const] : []),
    ...(can.category ? ['category' as const] : []),
    ...(memo ? ['memo' as const] : []),
    ...(can.amount ? ['outflow' as const, 'inflow' as const] : []),
  ];
  /** The lines shown: those being typed, else the split's own. */
  const split = draft ?? (t.lines ? startSplit(t) : null);

  /** Where the cursor goes after a cell: the next or previous cell of this row, or the same cell a row down or up. */
  const go = (from: Field, move: Move, cell: HTMLElement | null) => {
    setInvalid(false);
    if (move === 'next' || move === 'prev') {
      const i = order.indexOf(from) + (move === 'next' ? 1 : -1);
      setEditing(order[i] ?? null);
      return;
    }
    setEditing(null);
    if (move && cell) openBelow(cell, from, move);
  };

  /**
   * A split's lines after an edit: saved once they add up to its amount (each edit after that saved as made), else
   * held with Actual's "Amount left" row. A reconciled transaction asks before its amount changes.
   */
  const keepLines = (next: SplitDraft, anyway = false) => {
    const c = splitChange(t, next, viewNow(), anyway);
    if (c === 'confirm') {
      const at = document.querySelector<HTMLElement>(`[data-split-of="${t.id}"]`);
      if (at) setAsking({ edit: { split: next }, at });
      setDraft(next);
      return;
    }
    if (c) setDraft(keep(c) ? null : next);
    // Lines that add up and are what the budget has need no holding.
    else setDraft(balanced(next, currency) ? null : next);
  };

  /** Saves one cell's edit, asking first where desktop would; false when the text isn't one the cell takes. */
  const save = (field: Field, edit: CellEdit | null, move: Move, cell: HTMLElement | null): boolean => {
    if (edit === null) {
      setInvalid(true);
      return false;
    }
    // A split's amount is what its lines must come to.
    if (t.split && 'amount' in edit) {
      keepLines({ ...(draft ?? startSplit(t)), total: edit.amount });
      go(field, move, cell);
      return true;
    }
    if ('categoryId' in edit && edit.categoryId === SPLIT) {
      if (!t.split) setDraft(startSplit(t));
      setEditing(null);
      // The first line's amount is next, as Actual moves there.
      if (cell)
        requestAnimationFrame(() =>
          (
            cell.closest('tr')?.nextElementSibling?.querySelector('[data-field="outflow"]') as HTMLElement | null
          )?.click(),
        );
      return true;
    }
    if ('categoryId' in edit) setDraft(null);
    const c = cellChange(t, edit, viewNow());
    if (c === 'confirm') {
      if (cell) setAsking({ edit, at: cell });
      setEditing(null);
      return true;
    }
    if (c) keep(c);
    go(field, move, cell);
    return true;
  };

  const cell = (field: Field): RowCell => {
    let el: HTMLTableCellElement | null = null;
    const open = editing === field;
    const opens = !open && order.includes(field);
    return {
      td: {
        ref: (r) => {
          el = r;
        },
        'data-field': order.includes(field) ? field : undefined,
        tabIndex: opens ? 0 : undefined,
        onClick: () => opens && setEditing(field),
        onKeyDown: (e) => {
          if (opens && (e.key === 'Enter' || e.key === 'F2')) {
            e.preventDefault();
            setEditing(field);
          }
        },
      },
      open,
      invalid,
      save: (edit, move) => save(field, edit, move, el),
      leave: (move) => go(field, move, el),
      cancel: () => {
        setEditing(null);
        setInvalid(false);
      },
    };
  };

  return {
    cell,
    /** The amount shown: what the lines must come to while they're typed. */
    total: draft ? draft.total : t.amount,
    /** The split's lines, for SplitLines; null when it isn't split. */
    lines: split && {
      lines: t.lines && !draft ? t.lines : split.lines,
      onEdit: (i: number, set: Parameters<typeof lineEdit>[2]) => {
        const next = lineEdit(split, i, set, currency);
        keepLines(next);
        return next.lines.length > split.lines.length;
      },
      onRemove: (i: number) => keepLines(removeLine(split, i)),
    },
    /** Lines held that don't add up yet, for AmountLeft. */
    unbalanced: draft &&
      !balanced(draft, currency) && {
        draft,
        onDistribute: () => keepLines(distribute(draft, currency)),
        onAddLine: () => setDraft(addLine(draft)),
        onDiscard: () => setDraft(null),
      },
    /** A change to a reconciled transaction waiting for a yes, for Confirm. */
    asking: asking && {
      triggerRef: { current: asking.at },
      onConfirm: () => {
        if ('split' in asking.edit) keepLines(asking.edit.split, true);
        else {
          const c = cellChange(t, asking.edit, viewNow(), true);
          if (c && c !== 'confirm') keep(c);
        }
        setAsking(null);
      },
      onCancel: () => setAsking(null),
    },
  };
}
