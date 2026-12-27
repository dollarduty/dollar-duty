// A register row, as Actual's TransactionsTable row: click a cell to type into it, Tab across, Enter down a column,
// Escape to leave it as it was (use-row-editing.ts). "Split Transaction" in the category list splits it; a split's lines
// show beneath it, typed into like the row.
import { memo as memoized, useContext } from 'react';
import type { Change } from '../../engine/budget/changes';
import type { Transaction } from '../../engine/budget/model';
import { useView } from '../data/context';
import { numericDate } from '../model/months';
import { amountText, canSplit, cellChange, isDay, needsCategory } from '../../engine/edit';
import { categoryLabel, NO_CATEGORY, signedAmount } from '../model/register';
import { Money } from '../ui/Money';
import { useChanged } from '../ui/changed';
import { ClearedMark } from './ClearedMark';
import { FlagMenu } from './FlagMenu';
import { MemoText } from './MemoText';
import { CategoryCell, PayeeCell, TextCell } from '../ui/cell-editors';
import type { Field } from './cells';
import { AmountLeft, SplitLines } from './SplitLines';
import { BalancesContext, useColumns } from './columns';
import { ReviewMark } from './ReviewMark';
import { Confirm, Icon } from '../kit';
import { type RowCell, useRowEditing } from './use-row-editing';
import { useRowMenu } from './use-row-menu';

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
  onSelect: (id: string, on: boolean, range: boolean) => void;
  /** Makes this row the only selected one. */
  onOnly: (id: string) => void;
  /** Changed so it no longer matches the register's filters: kept in place, dimmed, until they change (AccountPage). */
  left?: boolean;
}) {
  const view = useView();
  const { currency } = view;
  // The register's columns (columns.ts). With no Memo column (turned off, or a narrow window) a memo
  // shows as a note beside the payee instead.
  const columns = useColumns();
  const { check, memo } = columns;
  const balances = useContext(BalancesContext);
  const editing = useRowEditing(t, keep);
  const { total, lines } = editing;
  const out = currency.sign(total) < 0;

  const cell = (
    field: Field,
    content: React.ReactNode,
    editor: (at: RowCell) => React.ReactNode,
    className?: string,
  ) => {
    const at = editing.cell(field);
    return (
      <td {...at.td} className={at.open ? 'edit' : className}>
        {at.open ? editor(at) : content}
      </td>
    );
  };
  const amountEditor = (column: 'outflow' | 'inflow') => (at: RowCell) => (
    <TextCell
      label={column === 'outflow' ? 'Outflow' : 'Inflow'}
      align="right"
      sums
      invalid={at.invalid}
      initial={
        (column === 'outflow') === out && currency.sign(total) !== 0 ? amountText(Math.abs(total), currency) : ''
      }
      onCommit={(text, move) => {
        // An empty cell in the column the amount isn't in leaves the amount alone.
        if (!text.trim() && ((column === 'outflow') !== out || currency.sign(total) === 0)) {
          at.leave(move);
          return true;
        }
        const amount = signedAmount(column, text, currency);
        return at.save(amount === null ? null : { amount }, move);
      }}
      onCancel={at.cancel}
    />
  );

  // On this row alone, unless it is already among the selected.
  const menu = useRowMenu(lines !== null, () => {
    if (!selected) onOnly(t.id);
  });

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
        {...menu}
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
        {cell('date', numericDate(t.date, currency.dates), (at) => (
          <TextCell
            type="date"
            dates={currency.dates}
            label="Date"
            initial={t.date}
            invalid={at.invalid}
            onCommit={(text, move) => at.save(isDay(text) ? { date: text } : null, move)}
            onCancel={at.cancel}
          />
        ))}
        {check &&
          cell('checkNumber', t.checkNumber, (at) => (
            <TextCell
              label="Check number"
              initial={t.checkNumber ?? ''}
              nextCheck={view.accounts.find((a) => a.id === t.accountId)?.nextCheckNumber ?? 1}
              onCommit={(text, move) => at.save({ checkNumber: text }, move)}
              onCancel={at.cancel}
            />
          ))}
        {cell('payee', <PayeeText payee={t.payee} memo={memo ? '' : (t.memo ?? '')} />, (at) => (
          <PayeeCell
            initial={t.payee}
            accountId={t.accountId}
            transfers={false}
            onPick={(p, move) => at.save({ payee: p && 'payee' in p ? p.payee : null }, move)}
            onCancel={at.cancel}
          />
        ))}
        {cell(
          'category',
          lines ? (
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
          (at) => (
            <CategoryCell
              initial={lines ? '' : t.categoryId ? t.category : ''}
              split={!lines && canSplit(t)}
              onPick={(id, move) => at.save({ categoryId: id }, move)}
              onCancel={at.cancel}
            />
          ),
          lines ? 'split' : t.categoryId ? undefined : 'none',
        )}
        {memo &&
          cell('memo', <MemoText memo={t.memo} />, (at) => (
            <TextCell
              label="Memo"
              initial={t.memo ?? ''}
              onCommit={(text, move) => at.save({ memo: text }, move)}
              onCancel={at.cancel}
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
      {lines && <SplitLines {...lines} accountId={t.accountId} all={all} editable={canSplit(t)} />}
      {editing.unbalanced && <AmountLeft {...editing.unbalanced} all={all} />}
      {editing.asking && <Confirm {...editing.asking} message="This transaction is reconciled. Change it anyway?" />}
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
