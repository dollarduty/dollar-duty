// A register row, as Actual's TransactionsTable row: click a cell to type into it, Tab across, Enter down a column,
// Escape to leave it as it was. Each cell is one change (model/register.ts). A reconciled transaction asks before its
// amount or date changes. "Split Transaction" in the category list splits it; a split's lines show beneath it, typed
// into like the row, and held as a SplitDraft until they add up to its amount.
import { memo as memoized, useContext, useEffect, useRef, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import { SPLIT, type Transaction } from '../../engine/budget/model';
import { useView } from '../data/context';
import { numericDate } from '../model/months';
import { amountText, type CellEdit, canSplit, cellChange, editable, isDay, needsCategory } from '../../engine/edit';
import {
  addLine,
  balanced,
  categoryLabel,
  distribute,
  NO_CATEGORY,
  lineEdit,
  removeLine,
  type SplitDraft,
  signedAmount,
  splitChange,
  startSplit,
} from '../model/register';
import { Money } from '../ui/Money';
import { useChanged } from '../ui/changed';
import { ClearedMark } from './ClearedMark';
import { FlagMenu } from './FlagMenu';
import { MemoText } from './MemoText';
import { CategoryCell, PayeeCell, TextCell } from '../ui/cell-editors';
import { type Field, openBelow } from './cells';
import { AmountLeft, SplitLines } from './SplitLines';
import { BalancesContext, useColumns } from './columns';
import { ReviewMark } from './ReviewMark';
import { Confirm, Icon, type Move } from '../kit';
import { useHoldsEdit } from '../../views/view-offer';
import { openRowMenu } from './SelectionMenu';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Drawn again only when its own transaction, tick or columns change: its handlers take the row's id, so a register gives every row the same ones. */
export const TransactionRow = memoized(function TransactionRow({
  t,
  all,
  keep,
  selected,
  onSelect,
  onOnly,
  left = false,
}: {
  t: Transaction;
  all: boolean;
  keep: (c: Change) => boolean;
  selected: boolean;
  onSelect: (id: string, on: boolean, range: boolean) => void /** Makes this row the only selected one. */;
  onOnly: (
    id: string,
  ) => void /** Changed so it no longer matches the register's filters: kept in place, dimmed, until they change (AccountPage). */;
  left?: boolean;
}) {
  const view = useView();
  const { currency } = view;
  const [editing, setEditing] = useState<Field | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [asking, setAsking] = useState<{ edit: CellEdit | { split: SplitDraft }; at: HTMLElement } | null>(null);
  const [draft, setDraft] = useState<SplitDraft | null>(null);
  // A split that doesn't add up yet is not saved: the phone view waits for it (views/view-offer.ts).
  useHoldsEdit(draft !== null);
  const can = editable(t, view);
  // The register's columns (columns.ts). With no Memo column (turned off, or a narrow window) a memo
  // shows as a note beside the payee instead.
  const columns = useColumns();
  const { check, memo } = columns;
  const balances = useContext(BalancesContext);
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
  /** The amount shown: what the lines must come to while they're typed. */
  const total = draft ? draft.total : t.amount;
  const out = currency.sign(total) < 0;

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
  const lines = (next: SplitDraft, anyway = false) => {
    const c = splitChange(t, next, view, anyway);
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
      lines({ ...(draft ?? startSplit(t)), total: edit.amount });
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
    const c = cellChange(t, edit, view);
    if (c === 'confirm') {
      if (cell) setAsking({ edit, at: cell });
      setEditing(null);
      return true;
    }
    if (c) keep(c);
    go(field, move, cell);
    return true;
  };

  const cell = (
    field: Field,
    content: React.ReactNode,
    editor: (here: () => HTMLElement | null) => React.ReactNode,
    className?: string,
  ) => {
    let el: HTMLTableCellElement | null = null;
    const here = () => el;
    const open = order.includes(field);
    return (
      <td
        ref={(r) => {
          el = r;
        }}
        data-field={open ? field : undefined}
        className={editing === field ? 'edit' : className}
        tabIndex={open && editing !== field ? 0 : undefined}
        onClick={() => open && editing !== field && setEditing(field)}
        onKeyDown={(e) => {
          if (open && editing !== field && (e.key === 'Enter' || e.key === 'F2')) {
            e.preventDefault();
            setEditing(field);
          }
        }}
      >
        {editing === field ? editor(here) : content}
      </td>
    );
  };
  const cancel = () => {
    setEditing(null);
    setInvalid(false);
  };
  const amountEditor = (column: 'outflow' | 'inflow') => (here: () => HTMLElement | null) => (
    <TextCell
      label={column === 'outflow' ? 'Outflow' : 'Inflow'}
      align="right"
      sums
      invalid={invalid}
      initial={
        (column === 'outflow') === out && currency.sign(total) !== 0 ? amountText(Math.abs(total), currency) : ''
      }
      onCommit={(text, move) => {
        // An empty cell in the column the amount isn't in leaves the amount alone.
        if (!text.trim() && ((column === 'outflow') !== out || currency.sign(total) === 0)) {
          go(column, move, here());
          return true;
        }
        const amount = signedAmount(column, text, currency);
        return save(column, amount === null ? null : { amount }, move, here());
      }}
      onCancel={cancel}
    />
  );

  // A right-click, Shift+F10 or the menu key on the row or one of its split's lines: the selected rows' menu
  // (SelectionMenu.tsx), on this row alone unless it is already among them. A field being typed in keeps the browser's.
  const row = useRef<HTMLTableRowElement>(null);
  const rowMenu = (tr: HTMLElement, e: Event) => {
    const target = e.target as HTMLElement;
    // Not from a popover or confirmation drawn elsewhere, whose events React passes up through the row.
    if (!tr.contains(target) || target.closest('input:not([type="checkbox"]), textarea, [contenteditable="true"]'))
      return;
    const key = e.type === 'keydown' ? (e as KeyboardEvent) : null;
    if (key && !(key.key === 'ContextMenu' || (key.shiftKey && key.key === 'F10'))) return;
    e.preventDefault();
    // Focus is on the row while the menu is open, so closing it comes back here.
    const back = tr.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : tr.querySelector<HTMLElement>('td[data-field]');
    back?.focus({ preventScroll: true });
    if (!selected) onOnly(t.id);
    const box = (back ?? tr).getBoundingClientRect();
    const at = key ? { x: box.left, y: box.bottom } : { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY };
    openRowMenu(tr, at.x, at.y);
  };
  // The split's lines are SplitLines' own rows, so they are listened for on the table body.
  const onLine = useRef(rowMenu);
  onLine.current = rowMenu;
  const hasLines = split !== null;
  useEffect(() => {
    const body = row.current?.parentElement;
    if (!hasLines || !body) return;
    const listen = (e: Event) => {
      const tr = (e.target as HTMLElement).closest<HTMLElement>('tr.line:not([data-split-error])');
      let above: Element | null = tr;
      while (above?.classList.contains('line')) above = above.previousElementSibling;
      if (tr && above === row.current) onLine.current(tr, e);
    };
    body.addEventListener('contextmenu', listen);
    body.addEventListener('keydown', listen);
    return () => {
      body.removeEventListener('contextmenu', listen);
      body.removeEventListener('keydown', listen);
    };
  }, [hasLines]);

  // A row whose content just changed (an edit here, an undo, another device's edit come with a sync) is lit for a moment
  // where it now is (register.css), as the budget rings a figure that changed: the eye finds what it did without
  // looking for the note in the corner. Not its sync state, which changes after every edit with nothing new to see.
  const changed = useChanged(
    JSON.stringify([
      t.date,
      t.amount,
      t.payee,
      t.category,
      t.memo,
      t.checkNumber,
      t.cleared,
      t.flag,
      t.review,
      t.accountName,
      t.lines,
    ]),
    t.id,
  );
  return (
    <>
      {/* Shift-click on a row ticks the rows from the last one ticked to it; ⌘ or Ctrl-click ticks or unticks it alone (a data grid's way, YNAB 4's too). A plain click still edits the cell. */}
      <tr
        ref={row}
        onContextMenu={(e) => rowMenu(e.currentTarget, e.nativeEvent)}
        onKeyDown={(e) => rowMenu(e.currentTarget, e.nativeEvent)}
        data-split-of={t.id}
        data-changed={changed}
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClickCapture={(e) => {
          if (
            !(e.shiftKey || e.metaKey || e.ctrlKey) ||
            (e.target as HTMLElement).closest('input, button, a, select, textarea')
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          // On a Mac, Ctrl-click is the right-click: it opens the menu and leaves the ticks alone.
          if (MAC && e.ctrlKey) return;
          onSelect(t.id, e.shiftKey ? true : !selected, e.shiftKey);
        }}
        className={
          [selected && 'selected', t.review && 'review', t.state !== 'synced' && 'waiting', left && 'left']
            .filter(Boolean)
            .join(' ') || undefined
        }
        title={
          t.state !== 'synced'
            ? 'Waiting to sync'
            : left
              ? 'No longer matches the filters. It goes when they change.'
              : undefined
        }
      >
        <td style={{ padding: 0, paddingInlineStart: 'calc(8px + var(--dd-edge, 0px))' }}>
          <input
            type="checkbox"
            aria-label="Select"
            checked={selected}
            onChange={(e) => onSelect(t.id, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)}
            style={{ verticalAlign: -2 }}
          />
        </td>
        <td className="dd-info-col">
          <ReviewMark t={t} keep={keep} />
        </td>
        {columns.flag && (
          <td className="dd-flag-col">
            <FlagMenu
              flag={t.flag || null}
              onFlag={(f) => {
                const c = cellChange(t, { flag: f }, view);
                if (c && c !== 'confirm') keep(c);
              }}
            />
          </td>
        )}
        {all && <td>{t.accountName}</td>}
        {cell('date', numericDate(t.date, currency.dates), (here) => (
          <TextCell
            type="date"
            dates={currency.dates}
            label="Date"
            initial={t.date}
            invalid={invalid}
            onCommit={(text, move) => save('date', isDay(text) ? { date: text } : null, move, here())}
            onCancel={cancel}
          />
        ))}
        {check &&
          cell('checkNumber', t.checkNumber, (here) => (
            <TextCell
              label="Check number"
              initial={t.checkNumber ?? ''}
              nextCheck={view.accounts.find((a) => a.id === t.accountId)?.nextCheckNumber ?? 1}
              onCommit={(text, move) => save('checkNumber', { checkNumber: text }, move, here())}
              onCancel={cancel}
            />
          ))}
        {cell('payee', <PayeeText payee={t.payee} memo={memo ? '' : (t.memo ?? '')} />, (here) => (
          <PayeeCell
            initial={t.payee}
            accountId={t.accountId}
            transfers={false}
            onPick={(p, move) => save('payee', { payee: p && 'payee' in p ? p.payee : null }, move, here())}
            onCancel={cancel}
          />
        ))}
        {cell(
          'category',
          split ? (
            <>
              <Icon name="chevron-down" size={8} style={{ marginRight: 4, verticalAlign: 0 }} />
              Split
            </>
          ) : // New YNAB's register names the category alone; the group shows on hover.
          !t.categoryId && !t.transferAccountId && !needsCategory(t.accountId, null, view) ? (
            NO_CATEGORY
          ) : (
            <span title={categoryLabel(t, view.categories)}>
              {categoryLabel(t, view.categories, view.rules === 'nynab')}
            </span>
          ),
          (here) => (
            <CategoryCell
              initial={split ? '' : t.categoryId ? t.category : ''}
              split={!split && canSplit(t)}
              onPick={(id, move) => save('category', { categoryId: id }, move, here())}
              onCancel={cancel}
            />
          ),
          split ? 'split' : t.categoryId ? undefined : 'none',
        )}
        {memo &&
          cell('memo', <MemoText memo={t.memo} />, (here) => (
            <TextCell
              label="Memo"
              initial={t.memo ?? ''}
              onCommit={(text, move) => save('memo', { memo: text }, move, here())}
              onCancel={cancel}
            />
          ))}
        {cell('outflow', out ? <Money amount={-total} symbol /> : null, amountEditor('outflow'), 'num')}
        {cell(
          'inflow',
          !out && currency.sign(total) !== 0 ? <Money amount={total} symbol /> : null,
          amountEditor('inflow'),
          'num inflow',
        )}
        {columns.balance && (
          <td className="num">{balances[t.id] !== undefined && <Money amount={balances[t.id]} symbol />}</td>
        )}
        {columns.cleared && (
          <td style={{ textAlign: 'center' }}>
            <ClearedMark
              cleared={t.cleared}
              reconciled={t.reconciled}
              onToggle={() => {
                const c = cellChange(t, { cleared: !t.cleared }, view);
                if (c && c !== 'confirm') keep(c);
              }}
            />
          </td>
        )}
      </tr>
      {split && (
        <SplitLines
          lines={t.lines && !draft ? t.lines : split.lines}
          accountId={t.accountId}
          all={all}
          editable={canSplit(t)}
          onEdit={(i, set) => {
            const next = lineEdit(split, i, set, currency);
            lines(next);
            return next.lines.length > split.lines.length;
          }}
          onRemove={(i) => lines(removeLine(split, i))}
        />
      )}
      {draft && !balanced(draft, currency) && (
        <AmountLeft
          draft={draft}
          all={all}
          onDistribute={() => lines(distribute(draft, currency))}
          onAddLine={() => setDraft(addLine(draft))}
          onDiscard={() => setDraft(null)}
        />
      )}
      {asking && (
        <Confirm
          triggerRef={{ current: asking.at }}
          message="This transaction is reconciled. Change it anyway?"
          onConfirm={() => {
            if ('split' in asking.edit) lines(asking.edit.split, true);
            else {
              const c = cellChange(t, asking.edit, view, true);
              if (c && c !== 'confirm') keep(c);
            }
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
});

/** The payee, and where the Memo column is dropped, a note that names the memo on hover and to a screen reader. */
function PayeeText({ payee, memo }: { payee: string; memo: string }) {
  if (!memo.trim()) return <span title={payee}>{payee}</span>;
  return (
    <span title={`${payee}\n${memo}`}>
      <span role="img" aria-label={`Memo: ${memo}`} className="dd-memo-note">
        <Icon name="note" size={12} />
      </span>
      {payee}
    </span>
  );
}
