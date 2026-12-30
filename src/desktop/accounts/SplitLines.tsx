// A split's lines beneath its transaction, as Actual's table draws its subtransactions: each line's memo, category and
// amount typed into in place, × to take a line away. While the lines don't add up to the transaction, Actual's
// "Amount left" row offers Distribute and Add Split; the budget keeps the lines once they add up (model/register.ts).
import { type HTMLAttributes, useEffect, useRef, useState } from 'react';
import { useCurrency, useViewNow, useViewPart } from '../data/context';
import type { Account } from '../../engine/budget/model';
import type { LinePayees } from '../../engine/budget/view';
import { amountText, typedAmount } from '../../engine/edit';
import {
  amountLeft,
  categoryLabel,
  type PayeePick,
  type RegisterLists,
  type SplitDraft,
  type SplitLine,
} from '../model/register';
import { Money } from '../ui/Money';
import { CategoryCell, PayeeCell, TextCell } from '../ui/cell-editors';
import { type Field, openBelow } from './cells';
import { type Columns, useColumns } from './columns';
import { MemoText } from './MemoText';
import { Button, Icon, type Move, Stack, Text } from '../kit';

type LineSet = Partial<Pick<SplitLine, 'categoryId' | 'amount' | 'memo' | 'transferAccountId' | 'payee'>>;

/** Key handlers for each row drawn, from the row they are part of (the new-transaction row's Escape). */
type RowKeys = Pick<HTMLAttributes<HTMLTableRowElement>, 'onKeyDown' | 'onKeyDownCapture'>;

/** A line's cells in Tab order; a narrow window has no Memo column. A line to a budget account has no category. */
const orderOf = (memo: boolean, category: boolean): Field[] => [
  'payee',
  ...(category ? ['category' as const] : []),
  ...(memo ? ['memo' as const] : []),
  'outflow',
  'inflow',
];

/** The lines of a split; `editable` false draws them as they are. A line's payee cell is the account it
 * transfers to, or its own payee; without either, the split's, in grey. */
export function SplitLines({
  lines,
  accountId,
  payee,
  all,
  editable,
  onEdit,
  onRemove,
  onDown,
  rowKeys,
}: {
  lines: (SplitLine & { transfer?: boolean })[];
  /** The split's own account. */
  accountId: string;
  /** The split's payee, which a line with none of its own goes by. */
  payee: string;
  all: boolean;
  editable: boolean;
  /** True when the edit added a line beneath (model/register.ts lineEdit): the typing goes on there. */
  onEdit: (index: number, set: LineSet) => boolean | undefined;
  onRemove: (index: number) => void;
  /** Enter in a line: the new-transaction row adds itself, as Actual's does. Else Enter moves down a column. */
  onDown?: () => void;
  rowKeys?: RowKeys;
}) {
  // A line added while these lines are shown (typed past the last one, or Add Split) opens at its first cell, as YNAB 4
  // focuses a new line's payee.
  const shown = useRef(lines.length);
  const grew = lines.length > shown.current;
  useEffect(() => {
    shown.current = lines.length;
  });
  return (
    <>
      {lines.map((l, i) => (
        <LineRow
          key={l.id ?? `new-${i}`}
          line={l}
          accountId={accountId}
          payee={payee}
          all={all}
          editable={editable}
          open={editable && grew && i === lines.length - 1}
          onEdit={(set) => onEdit(i, set)}
          onRemove={() => onRemove(i)}
          onDown={onDown}
          rowKeys={rowKeys}
        />
      ))}
    </>
  );
}

const onBudget = (accounts: readonly Account[], id: string) => accounts.find((a) => a.id === id)?.onBudget !== false;

/** What a line shows of the view: a part of it, as the row above reads it (TransactionRow), so a change elsewhere leaves the line as it is. */
function shownOf(line: SplitLine, accountId: string, view: RegisterLists & { linePayees: LinePayees }) {
  const { accounts, categories, currency } = view;
  const other = line.transferAccountId ? accounts.find((a) => a.id === line.transferAccountId) : undefined;
  // A transfer line has a category only when its money leaves the budget, as a transfer does.
  const needsCategory = !line.transferAccountId || (onBudget(accounts, accountId) && other?.onBudget === false);
  const category = needsCategory ? (categories.find((c) => c.id === line.categoryId)?.name ?? '') : 'Transfer';
  return {
    currency,
    /** The account it transfers to, as its payee cell says it. */
    to: other ? `Transfer : ${other.name}` : '',
    /** The payee it has of its own. */
    own: line.payee !== undefined ? (line.payee?.name ?? '') : (line.id && view.linePayees[line.id]?.name) || '',
    needsCategory,
    category,
    label: needsCategory
      ? categoryLabel({ categoryId: line.categoryId, category, split: false, transferAccountId: null }, categories)
      : category,
  };
}

/** What picking `pick` for a line changes: its transfer, or its own payee; none goes by the transaction's. */
function payeeSet(
  pick: PayeePick | null,
  now: { to: string | null; own: string },
  accounts: RegisterLists['accounts'],
  accountId: string,
): LineSet {
  const to = pick && 'transferTo' in pick ? pick.transferTo : null;
  const payee = pick && 'payee' in pick ? pick.payee : null;
  // A line to another account of the budget has no category.
  const keepsCategory = !to || (onBudget(accounts, accountId) && accounts.find((a) => a.id === to)?.onBudget === false);
  return {
    ...(to !== now.to && { transferAccountId: to, ...(!keepsCategory && { categoryId: null }) }),
    ...(!to && (payee?.name ?? '') !== now.own && { payee }),
  };
}

function LineRow({
  line,
  accountId,
  payee,
  all,
  editable: editableLine,
  open: opens,
  onEdit,
  onRemove,
  onDown,
  rowKeys,
}: {
  line: SplitLine & { transfer?: boolean };
  accountId: string;
  payee: string;
  all: boolean;
  editable: boolean;
  /** Opens at its first cell when it first shows. */
  open: boolean;
  onEdit: (set: LineSet) => boolean | undefined;
  onRemove: () => void;
  onDown?: () => void;
  rowKeys?: RowKeys;
}) {
  const viewNow = useViewNow();
  const { currency, to, own, needsCategory, category, label } = useViewPart((view) => shownOf(line, accountId, view));
  const [editing, setEditing] = useState<Field | null>(opens ? 'payee' : null);
  const [invalid, setInvalid] = useState(false);
  const out = currency.sign(line.amount) < 0;
  const columns = useColumns();
  const { memo } = columns;
  const ORDER = orderOf(memo, needsCategory);

  const go = (from: Field, move: Move, cell: HTMLElement | null) => {
    setInvalid(false);
    if (move === 'next' || move === 'prev') {
      setEditing(ORDER[ORDER.indexOf(from) + (move === 'next' ? 1 : -1)] ?? null);
      return;
    }
    setEditing(null);
    if (move && onDown) onDown();
    else if (move && cell) openBelow(cell, from, move);
  };
  const cancel = () => {
    setEditing(null);
    setInvalid(false);
  };
  const cell = (
    field: Field,
    content: React.ReactNode,
    editor: (here: () => HTMLElement | null) => React.ReactNode,
    className?: string,
    can = true,
  ) => {
    let el: HTMLTableCellElement | null = null;
    const open = editing === field;
    const editable = can && editableLine;
    return (
      <td
        ref={(r) => {
          el = r;
        }}
        data-field={editable ? field : undefined}
        className={open ? 'edit' : className}
        tabIndex={editable && !open ? 0 : undefined}
        onClick={() => editable && !open && setEditing(field)}
        onKeyDown={(e) => {
          if (editable && !open && (e.key === 'Enter' || e.key === 'F2')) {
            e.preventDefault();
            setEditing(field);
          }
        }}
      >
        {open ? editor(() => el) : content}
      </td>
    );
  };
  const amountEditor = (column: 'outflow' | 'inflow') => (here: () => HTMLElement | null) => (
    <TextCell
      label={column === 'outflow' ? 'Line outflow' : 'Line inflow'}
      align="right"
      sums
      invalid={invalid}
      initial={
        (column === 'outflow') === out && currency.sign(line.amount) !== 0
          ? amountText(Math.abs(line.amount), currency)
          : ''
      }
      onCommit={(text, move) => {
        // An empty cell in the column the amount isn't in leaves it alone.
        if (!text.trim() && ((column === 'outflow') !== out || currency.sign(line.amount) === 0)) {
          go(column, move, here());
          return true;
        }
        const n = text.trim() ? typedAmount(text, currency) : 0;
        if (n === null) {
          setInvalid(true);
          return false;
        }
        const amount = column === 'outflow' ? -n : n;
        // A line added beneath for the rest takes the typing over.
        if (currency.sign(amount - line.amount) !== 0 && onEdit({ amount }) === true) {
          setEditing(null);
          setInvalid(false);
          return true;
        }
        go(column, move, here());
        return true;
      }}
      onCancel={cancel}
    />
  );

  return (
    <tr className="line" {...rowKeys}>
      <td style={{ textAlign: 'center', padding: 0 }}>
        {editableLine && (
          <button
            type="button"
            aria-label="Remove line"
            title="Remove line"
            onClick={onRemove}
            style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', color: 'var(--d-tool)' }}
          >
            <Icon name="close" size={8} />
          </button>
        )}
      </td>
      <td />
      {columns.flag && <td />}
      {all && <td />}
      <td />
      {columns.check && <td />}
      {cell('payee', to || own || <span style={{ color: 'var(--d-muted)' }}>{payee}</span>, (here) => (
        <PayeeCell
          initial={to || own}
          accountId={accountId}
          transfers
          onPick={(pick, move) => {
            const set = payeeSet(pick, { to: line.transferAccountId ?? null, own }, viewNow().accounts, accountId);
            if (Object.keys(set).length) onEdit(set);
            go('payee', move, here());
          }}
          onCancel={cancel}
        />
      ))}
      {cell(
        'category',
        label,
        (here) => (
          <CategoryCell
            initial={category}
            onPick={(id, move) => {
              if (id !== line.categoryId) onEdit({ categoryId: id });
              go('category', move, here());
            }}
            onCancel={cancel}
          />
        ),
        line.categoryId || !needsCategory ? undefined : 'none',
        needsCategory,
      )}
      {memo &&
        cell(
          'memo',
          <MemoText memo={line.memo} />,
          (here) => (
            <TextCell
              label="Line memo"
              initial={line.memo}
              onCommit={(text, move) => {
                if (text.trim() !== line.memo.trim()) onEdit({ memo: text });
                go('memo', move, here());
                return true;
              }}
              onCancel={cancel}
            />
          ),
          undefined,
        )}
      {cell('outflow', out ? <Money amount={-line.amount} symbol /> : null, amountEditor('outflow'), 'num')}
      {cell(
        'inflow',
        !out && currency.sign(line.amount) !== 0 ? <Money amount={line.amount} symbol /> : null,
        amountEditor('inflow'),
        'num',
      )}
      {columns.balance && <td />}
      {columns.cleared && <td />}
    </tr>
  );
}

/** Actual's TransactionError row: what is still to assign, Distribute, Add Split, and (ours) Discard, as the budget can't keep lines that don't add up. */
export function AmountLeft({
  draft,
  all,
  onDistribute,
  onAddLine,
  onDiscard,
  rowKeys,
}: {
  draft: SplitDraft;
  all: boolean;
  onDistribute: () => void;
  onAddLine: () => void;
  onDiscard: () => void;
  rowKeys?: RowKeys;
}) {
  const currency = useCurrency();
  const left = amountLeft(draft, currency);
  const columns = useColumns();
  return (
    <tr className="line" data-split-error="" {...rowKeys}>
      <td colSpan={registerColumns(all, columns)} style={{ height: 36, backgroundColor: 'var(--d-neg-bg)' }}>
        <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 5, padding: '0 5px' }}>
          <Text style={{ color: 'var(--d-neg-fg)', whiteSpace: 'nowrap' }}>
            Amount left:{' '}
            <Money
              amount={currency.sign(draft.total) < 0 ? -left : left}
              symbol
              style={{ fontWeight: 'var(--fw-medium)' }}
            />
          </Text>
          <Text style={{ color: 'var(--d-neg-fg)', marginLeft: 10 }}>Not saved until the lines add up.</Text>
          <Stack style={{ flex: 1 }} />
          <Button variant="bare" className="k-btn-medium" onPress={onDiscard}>
            Discard
          </Button>
          <Button variant="normal" onPress={onDistribute}>
            Distribute
          </Button>
          <Button variant="primary" style={{ padding: '4px 10px' }} onPress={onAddLine}>
            Add Split
          </Button>
        </Stack>
      </td>
    </tr>
  );
}

/**
 * How many columns a register has: the select box, Account in All accounts, Date, Check, Payee, Category, Memo,
 * Outflow, Inflow, Running Balance and Cleared, less those `columns` (as drawn) leaves out.
 */
export function registerColumns(all: boolean, columns: Columns): number {
  // Seven always there: the select box, the review mark, Date, Payee, Category, Outflow and Inflow.
  return (
    7 +
    Number(columns.flag) +
    Number(all) +
    Number(columns.check) +
    Number(columns.memo) +
    Number(columns.balance) +
    Number(columns.cleared)
  );
}
