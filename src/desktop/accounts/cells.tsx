// The editors a register cell opens into, as Actual's TransactionsTable draws them: a plain field for the date, memo and
// amounts, and autocompletes for the payee and category. Each ends by saying where the cursor goes next.
import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { balanceKind, type Category, SPLIT } from '../../engine/budget/model';
import { type CategoryGuess, guessReason } from '../../engine/budget/view';
import { isDay, stepCheckNumber } from '../../engine/edit';
import { useChange, useOpenBudget, useView } from '../data/context';
import { addedOne, newCategoryFrom, newNameCheck, takesCategories } from '../model/new-group';
import { continuesSum } from '../model/sum-keys';
import { dayKey, dayPlaceholder, numericDate, typedDay } from '../model/months';
import { categoryOptions, type PayeeOption, payeeOptions, type PayeePick } from '../model/register';
import { Autocomplete, type Move, type Option } from '../kit/Autocomplete';
import { Button, Icon, OnTop } from '../kit';
import { Money } from '../ui/Money';

export type { Move };
export type Field = 'date' | 'account' | 'checkNumber' | 'payee' | 'memo' | 'category' | 'outflow' | 'inflow';

export const fieldInput = css({
  all: 'unset',
  boxSizing: 'border-box',
  width: '100%',
  height: 32,
  padding: '0 7px',
  font: 'inherit',
  color: 'var(--d-text)',
  background: 'var(--d-card)',
  boxShadow: `inset 0 0 0 1px var(--d-focus)`,
  '&[aria-invalid="true"]': { boxShadow: `inset 0 0 0 1px var(--d-neg-text)` },
  // `all: unset` takes a select's own look too, and with it the centred text and the chevron: give those back.
  'select&': { appearance: 'auto', alignItems: 'center', cursor: 'pointer' },
});

/** The key that ends an edit, and where it sends the cursor: Tab across, Enter down (Shift goes back or up). */
export function moveOf(e: KeyboardEvent): Move | undefined {
  if (e.key === 'Tab') return e.shiftKey ? 'prev' : 'next';
  if (e.key === 'Enter') return e.shiftKey ? 'up' : 'down';
  return undefined;
}

/** A field typed into: the date (with YNAB 4's keys: T today, Up and Down a day, m/M and y/Y the month's and year's ends), check number, memo, or an amount. */
export function TextCell({
  initial,
  label,
  type = 'text',
  dates,
  align,
  sums,
  invalid,
  nextCheck,
  onCommit,
  onCancel,
}: {
  initial: string;
  label: string;
  /** 'date' is a day, read and shown in the budget's date locale (`dates`), as the register shows it. */
  type?: 'text' | 'date';
  dates?: string;
  align?: 'right';
  /** An amount: + × ÷ and − go on from the figure in it, as YNAB 4's calculator does (model/sum-keys.ts). */
  sums?: boolean;
  invalid?: boolean;
  /** A check number, as desktop's CheckNumberField: Up or + one more, Down one less, Alt-N this account's next. */
  nextCheck?: number;
  /** False keeps the field open: the text isn't one the cell takes. */
  onCommit: (text: string, move: Move) => boolean | undefined;
  onCancel: () => void;
}) {
  const { today } = useView();
  const input = useRef<HTMLInputElement>(null);
  // An edit ends once: a key that commits or cancels, then the blur as the field goes, is still one edit.
  const done = useRef(false);
  useEffect(() => input.current?.select(), []);
  const day = type === 'date' && dates !== undefined;
  const commit = (text: string, move: Move) => {
    if (done.current) return;
    done.current = true;
    // A day is handed on as ISO, or as the text it couldn't read, so the caller's own check turns it away.
    if (onCommit(day ? (typedDay(text, dates) ?? text) : text, move) === false) done.current = false;
  };
  return (
    <input
      ref={input}
      type="text"
      aria-label={label}
      aria-invalid={invalid}
      placeholder={day ? dayPlaceholder(dates) : undefined}
      dir={day ? 'ltr' : undefined}
      defaultValue={day && isDay(initial) ? numericDate(initial, dates) : initial}
      className={fieldInput}
      style={{ textAlign: align }}
      onKeyDown={(e) => {
        const move = moveOf(e);
        const dayText =
          day && !e.metaKey && !e.ctrlKey && !e.altKey ? dayKey(e.key, e.currentTarget.value, dates, today) : null;
        const step =
          nextCheck === undefined
            ? null
            : e.key === 'ArrowUp' || e.key === '+'
              ? 'up'
              : e.key === 'ArrowDown'
                ? 'down'
                : (e.altKey || e.ctrlKey) && e.code === 'KeyN'
                  ? 'next'
                  : null;
        if (e.key === 'Escape') {
          done.current = true;
          onCancel();
        } else if (move) commit(e.currentTarget.value, move);
        else if (
          sums &&
          continuesSum(e.key, e.currentTarget.value, e.currentTarget.selectionStart, e.currentTarget.selectionEnd, true)
        ) {
          const end = e.currentTarget.value.length;
          e.currentTarget.setSelectionRange(end, end);
          return;
        } else if (dayText !== null) {
          e.currentTarget.value = dayText;
          e.currentTarget.select();
        } else if (step && nextCheck !== undefined)
          e.currentTarget.value = stepCheckNumber(e.currentTarget.value, step, nextCheck);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onBlur={(e) => commit(e.currentTarget.value, null)}
    />
  );
}

/** Actual's PayeeAutocomplete: payees, a new one by the name typed, and (for a new transaction) the other accounts as transfers. */
export function PayeeCell({
  initial,
  accountId,
  transfers,
  onPick,
  onCancel,
}: {
  initial: string;
  accountId: string | null;
  transfers: boolean;
  onPick: (pick: PayeePick | null, move: Move) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const options = (q: string): Option<PayeePick>[] =>
    payeeOptions(q, view, accountId, transfers).map((o: PayeeOption) =>
      o.kind === 'new'
        ? {
            key: `new:${o.name}`,
            label: o.name,
            value: { payee: { id: null, name: o.name } },
            render: <span>Create payee “{o.name}”</span>,
          }
        : o.kind === 'payee'
          ? {
              key: o.payee.id,
              label: o.payee.name,
              group: 'Payees',
              value: { payee: { id: o.payee.id, name: o.payee.name } },
            }
          : {
              key: `to:${o.account.id}`,
              label: `Transfer : ${o.account.name}`,
              group: 'Transfer to/from',
              value: { transferTo: o.account.id },
              render: o.account.name,
            },
    );
  return (
    <Autocomplete
      initial={initial}
      options={options}
      prefer={(o) => !o.key.startsWith('new:')}
      onPick={onPick}
      onEmpty={(move) => onPick(null, move)}
      onCancel={onCancel}
      ariaLabel="Payee"
      className={fieldInput}
    />
  );
}

/**
 * A split line's payee cell, as desktop's split editor has it: another account makes the line a transfer there.
 * Clearing the field leaves none.
 */
export function LineTransferCell({
  initial,
  accountId,
  onPick,
  onCancel,
}: {
  initial: string;
  accountId: string;
  onPick: (to: string | null, move: Move) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const options = (q: string): Option<string>[] =>
    payeeOptions(q, view, accountId, true)
      .flatMap((o: PayeeOption) => (o.kind === 'transfer' ? [o.account] : []))
      .map((a) => ({
        key: a.id,
        label: `Transfer : ${a.name}`,
        group: 'Transfer to/from',
        value: a.id,
        render: a.name,
      }));
  return (
    <Autocomplete
      initial={initial}
      options={options}
      onPick={onPick}
      onEmpty={(move) => onPick(null, move)}
      onCancel={onCancel}
      ariaLabel="Transfer to"
      className={fieldInput}
    />
  );
}

/** The value of the category list's last option, Add category…, followed by what was typed. */
const ADD = '\u0000add-category:';

/**
 * Actual's CategoryAutocomplete: the categories by master category, Income first. Clearing the field leaves none. With
 * `split`, "Split Transaction" comes first, as Actual offers it, and picks SPLIT. Last comes Add category…, as YNAB 4's
 * register list ends with "Add New Category": it opens NewCategory with what was
 * typed, which then picks the category it made. A name that matches nothing highlights it, so Enter offers to add one.
 * With `availableOn` (a transaction's date), each category shows its Available in that month (this month if the budget
 * doesn't have it), as new YNAB's list does, drawn as the Move card's list draws it (ui/CategoryPick.tsx).
 */
export function CategoryCell({
  initial,
  split,
  availableOn,
  onPick,
  onCancel,
}: {
  initial: string;
  split?: boolean;
  availableOn?: string;
  onPick: (categoryId: string | null, move: Move) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const monthOf = (day: string) => view.months.find((m) => m.month === day.slice(0, 7));
  const month = availableOn === undefined ? undefined : (monthOf(availableOn) ?? monthOf(view.today));
  /** The name, then what it holds; income has no Available, so its name alone. */
  const withAvailable = (c: Category): ReactNode => {
    const amount = month?.categories[c.id]?.[2];
    if (amount === undefined) return undefined;
    const tone = balanceKind(view.currency, amount);
    return (
      <>
        <span className="dd-catpick-name">{c.name}</span>
        <bdi className="dd-catpick-amount" data-tone={tone} dir="ltr">
          <Money amount={amount} symbol />
        </bdi>
      </>
    );
  };
  const [adding, setAdding] = useState<string | null>(null);
  const canAdd = view.groups.some(takesCategories);
  const options = (q: string): Option<string>[] => [
    ...(split && (!q.trim() || 'split transaction'.includes(q.trim().toLowerCase()))
      ? [
          {
            key: SPLIT,
            label: 'Split Transaction',
            value: SPLIT,
            render: (
              <span style={{ fontWeight: 'var(--fw-medium)' }}>
                <Icon name="split" size={10} style={{ marginRight: 5 }} />
                Split Transaction
              </span>
            ),
          },
        ]
      : []),
    ...categoryOptions(q, view).map((c: Category) => ({
      key: c.id,
      label: c.name,
      group: c.group,
      value: c.id,
      render: withAvailable(c),
    })),
    ...(canAdd
      ? [
          {
            key: ADD,
            label: 'Add category…',
            group: '',
            value: ADD + q,
            render: (
              <span>
                <Icon name="add" size={10} style={{ marginRight: 5 }} />
                {q.trim() ? `Add category “${q.trim()}”…` : 'Add category…'}
              </span>
            ),
          },
        ]
      : []),
  ];
  if (adding !== null) return <NewCategory typed={adding} onAdded={onPick} onCancel={onCancel} />;
  return (
    <Autocomplete
      initial={initial}
      options={options}
      prefer={(o) => o.key !== SPLIT && o.key !== ADD}
      onPick={(v, move) => (v.startsWith(ADD) ? setAdding(v.slice(ADD.length)) : onPick(v, move))}
      onEmpty={(move) => onPick(null, move)}
      onCancel={onCancel}
      ariaLabel="Category"
      className={fieldInput}
    />
  );
}

/**
 * A new row's category, with "Suggested" (and why, on hover) when it was guessed for the payee, until one is picked.
 * The name gives way to an ellipsis, never the mark.
 */
export function SuggestedMark({ guess, children }: { guess?: CategoryGuess | null; children: ReactNode }) {
  if (!guess) return <>{children}</>;
  return (
    <span className="dd-guessed">
      <span>{children}</span>
      <span className="dd-suggested" title={guessReason(guess)}>
        Suggested
      </span>
    </span>
  );
}

/**
 * YNAB 4's Add New Category, from a register's category field: the group (from "Group: Name" typed, or the first) and
 * the name, under the cell. Add (or Enter) makes the category and picks it, moving on to the next cell; Escape or
 * leaving it gives up, as the field does. A name the group already has, or one the budget can't take, says why and
 * isn't sent; the engine checks it again (categories.ts addCategory).
 */
function NewCategory({
  typed,
  onAdded,
  onCancel,
}: {
  typed: string;
  onAdded: (categoryId: string, move: Move) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const open = useOpenBudget();
  const change = useChange();
  const start = newCategoryFrom(typed, view.groups);
  const groups = view.groups.filter(takesCategories);
  const [groupId, setGroupId] = useState(start.groupId ?? '');
  const [name, setName] = useState(start.name);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const why = useId();
  const group = groups.find((g) => g.id === groupId);
  const { ready, problem } = newNameCheck('category', name, group?.categories.map((c) => c.name) ?? [], group?.name);
  useLayoutEffect(() => setBox(anchor.current?.closest('td')?.getBoundingClientRect() ?? null), []);
  const add = () => {
    if (!ready || !group) return;
    const before = open.view().categories.map((c) => c.id);
    if (!change({ addCategory: { name: name.trim(), masterId: group.id } }).saved) return;
    const id = addedOne(
      before,
      open.view().categories.map((c) => c.id),
    );
    if (id) onAdded(id, 'next');
    else onCancel();
  };
  return (
    <>
      <span
        ref={anchor}
        className={fieldInput}
        style={{ display: 'flex', alignItems: 'center', color: 'var(--d-text-2)' }}
      >
        {name.trim() || 'New category'}
      </span>
      {box && (
        <OnTop into={anchor.current?.closest<HTMLElement>('[role="dialog"]')}>
          <div
            ref={panel}
            role="dialog"
            aria-label="Add category"
            className="k-popover"
            style={{
              position: 'fixed',
              top: box.bottom + 2,
              left: box.left,
              width: Math.max(box.width, 280),
              padding: 10,
              display: 'grid',
              gap: 8,
              zIndex: 50,
            }}
            onBlur={(e) => {
              if (!panel.current?.contains(e.relatedTarget as Node | null)) onCancel();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onCancel();
              else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) add();
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <label style={{ display: 'grid', gap: 3, fontSize: 'var(--fs-caption)', color: 'var(--d-text-2)' }}>
              Group
              <select className={fieldInput} value={groupId} onChange={(e) => setGroupId(e.currentTarget.value)}>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 'var(--fs-caption)', color: 'var(--d-text-2)' }}>
              Name
              <input
                // biome-ignore lint/a11y/noAutofocus: the panel opens to type the name
                autoFocus
                className={fieldInput}
                value={name}
                autoComplete="off"
                aria-invalid={problem ? true : undefined}
                aria-describedby={why}
                onChange={(e) => setName(e.currentTarget.value)}
              />
            </label>
            <span
              id={why}
              role="status"
              style={{ fontSize: 'var(--fs-caption)', color: 'var(--d-neg-text)', minHeight: problem ? undefined : 0 }}
            >
              {problem}
            </span>
            <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <Button variant="bare" onPress={onCancel}>
                Cancel
              </Button>
              <Button variant="primary" isDisabled={!ready || !group} onPress={add}>
                Add category
              </Button>
            </span>
          </div>
        </OnTop>
      )}
    </>
  );
}

/** The same field a row down or up: the next row that has one (a transaction or a split's line). */
function fieldBelow(cell: Element, field: string, move: 'down' | 'up'): HTMLElement | null {
  const step = (r: Element | null | undefined) => (move === 'down' ? r?.nextElementSibling : r?.previousElementSibling);
  let other = step(cell.closest('tr'));
  while (other && !other.querySelector(`[data-field="${field}"]`)) other = step(other);
  return other?.querySelector<HTMLElement>(`[data-field="${field}"]`) ?? null;
}

/** Enter and Shift-Enter go to the same field a row down or up, as Actual's table does, opened by a click. */
export function openBelow(cell: HTMLElement, field: Field, move: 'down' | 'up') {
  // At once, as the cell before closes: a frame later, a key typed in between would reach no field.
  fieldBelow(cell, field, move)?.click();
}

/**
 * The arrow keys move between cells while none is open, as in Actual's table: up and down a column, left and right
 * along a row. Enter then opens the cell.
 */
export function arrowKeys(e: KeyboardEvent<HTMLElement>) {
  const cell = e.target as HTMLElement;
  const field = cell.tagName === 'TD' ? cell.dataset.field : undefined;
  if (!field || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
  let to: HTMLElement | null | undefined = null;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') to = fieldBelow(cell, field, e.key === 'ArrowDown' ? 'down' : 'up');
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const cells = [...(cell.closest('tr')?.querySelectorAll<HTMLElement>('td[data-field]') ?? [])];
    to = cells[cells.indexOf(cell) + (e.key === 'ArrowRight' ? 1 : -1)];
  } else return;
  e.preventDefault();
  to?.focus();
}
