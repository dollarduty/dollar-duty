// The Budgeted figure (Assigned, on new YNAB's rules), typed into in place, and the keys that move between figures.
import { continuesSum } from '../model/sum-keys';
import { useEffect, useId, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { MONEY_WORDS } from '../../engine/budget/model';
import { budgetChange, editText } from '../../engine/edit';
import { useChange, useView } from '../data/context';
import { Icon } from '../kit';
import { useInspect } from './Inspector';
import { monthName } from '../model/months';
import { sayInBudget, sayOnceLanded } from './say';
import { cellText } from './table-look';

export function BudgetedCell({
  month,
  categoryId,
  name,
  budgeted,
  waiting,
}: {
  month: string;
  categoryId: string;
  name: string;
  budgeted: number;
  waiting: boolean;
}) {
  const { currency, rules } = useView();
  const change = useChange();
  const { select } = useInspect();
  const [editing, setEditingState] = useState(false);
  // The key that opened the field from the figure ("5", "+", "."), which the field starts with in place of the figure,
  // so nothing typed is lost (without this, "57" assigned 7). Null when opened by a click or Enter.
  const [first, setFirst] = useState<string | null>(null);
  // Typing in a row's figure picks that row, as YNAB's does: the inspector follows the field down the column with Tab or
  // Enter, so what it shows is always the row being typed in (without this, it stayed on the row first clicked).
  const setEditing = (on: boolean, key: string | null = null) => {
    if (on) select(categoryId, 'figure');
    setFirst(on ? key : null);
    setEditingState(on);
  };
  const word = MONEY_WORDS[rules ?? 'ynab4'].budgeted;
  const label = `${name}, ${word}, ${monthName(month, currency.dates)}`;
  const [problem, setProblem] = useState(false);
  const problemId = useId();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Leaving the field by Escape, or by Enter on the last row, lands back on the figure, so the keyboard keeps its place
  // in the grid (a click elsewhere, which blurs it, leaves focus where the click put it).
  const refocus = useRef(false);

  useEffect(() => {
    const field = input.current;
    // Opened by a key: the caret after it, to go on typing. Otherwise the figure selected, so typing replaces it.
    if (editing && field && first !== null) {
      // select() below focuses the field as it selects; setSelectionRange doesn't, so focus it first.
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    } else if (editing) field?.select();
    else if (refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [editing, first]);

  const commit = (text: string, move: 0 | 1 | -1, enter = false) => {
    const c = budgetChange(text, budgeted, month, categoryId, currency, true, rules);
    if (c === 'invalid') {
      // Enter, Tab or an arrow keep the field open on the sum, with why under it. Leaving it by a click elsewhere puts
      // the figure back as it was, closed, and says so, rather than leave a field open behind the next one ("abc", a click
      // away and a click on the next row would leave two fields open).
      if (move === 0) {
        setProblem(false);
        setEditing(false);
        sayInBudget(
          `Couldn’t read “${text.trim()}” as a sum. ${name} left at ${currency.format(currency.sign(budgeted) === 0 ? 0 : budgeted)}.`,
        );
      } else setProblem(true);
      return;
    }
    if (c) {
      sayOnceLanded(`${month} ${categoryId}`);
      change(c);
    }
    // Enter on a figure left as it was only closes the field, as YNAB's Enter does, so a field opened by mistake leaves
    // no field open on the next row for a stray key to type over. Enter after a change goes on down the column, and
    // Tab and the arrows always move (P2-2).
    if (move && enter && !c) refocus.current = true;
    else if (move) refocus.current = !focusNextBudgetCell(input.current, move);
    setEditing(false);
    setProblem(false);
  };

  if (editing) {
    return (
      <span className="dd-budget-field">
        {/* The field does sums, as YNAB's: a mark at its start says so, and its tooltip how. */}
        <span className="dd-calc-hint" aria-hidden="true" title={CALC_HINT}>
          <Icon name="calculator" size={12} />
        </span>
        <input
          ref={input}
          // Zero opens as "0.00" like any other figure (selected, so typing replaces it), not as an empty field.
          defaultValue={first ?? (editText(budgeted, currency) || currency.plain(0))}
          aria-label={label}
          aria-description={CALC_HINT}
          title={CALC_HINT}
          aria-invalid={problem}
          aria-describedby={problem ? problemId : undefined}
          className={css({
            fontVariantNumeric: 'tabular-nums',
            ...budgetBox,
            paddingInlineStart: 22,
            textAlign: 'end',
            background: 'var(--d-card)',
            border: `1px solid ${problem ? 'var(--d-neg-text)' : 'var(--d-focus)'}`,
            boxShadow: `0 0 0 2px ${problem ? 'var(--d-neg-bg)' : 'var(--d-accent-soft)'}`,
            outline: 0,
            color: 'var(--d-text)',
            minWidth: 0,
            font: 'inherit',
          })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // Its default would press the figure focus lands back on, opening the field again.
              e.preventDefault();
              commit(e.currentTarget.value, e.shiftKey ? -1 : 1, true);
            } else if (e.key === 'Escape') {
              refocus.current = true;
              setProblem(false);
              setEditing(false);
            } else if (e.key === 'Tab') {
              e.preventDefault();
              commit(e.currentTarget.value, e.shiftKey ? -1 : 1);
            }
            // As YNAB's: ↓ and ↑ keep what was typed and go on to the next or previous row's figure, selected.
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              commit(e.currentTarget.value, e.key === 'ArrowDown' ? 1 : -1);
            }
            // F2 keeps what was typed and opens the cell's fills, as YNAB 4 does from the field.
            else if (e.key === 'F2') {
              e.preventDefault();
              const at = e.currentTarget;
              commit(at.value, 0);
              openFills(at);
            }
            // The figure selected, + × ÷ go on from it rather than type over it (model/sum-keys.ts); − still starts a
            // negative figure, as the budget's own minus does.
            else if (
              !e.metaKey &&
              !e.ctrlKey &&
              !e.altKey &&
              continuesSum(
                e.key,
                e.currentTarget.value,
                e.currentTarget.selectionStart,
                e.currentTarget.selectionEnd,
                false,
              )
            ) {
              const end = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(end, end);
            }
          }}
          onBlur={(e) => commit(e.currentTarget.value, 0)}
          // Why it couldn't read the sum goes once the sum is typed again.
          onChange={() => problem && setProblem(false)}
        />
        {problem && (
          <span id={problemId} role="alert" className="dd-budget-problem">
            Can’t read that: type a figure or a sum, as 40+15
          </span>
        )}
      </span>
    );
  }
  return (
    <button
      ref={button}
      type="button"
      data-budget-cell=""
      data-month={month}
      aria-label={`${label}, ${currency.format(currency.sign(budgeted) === 0 ? 0 : budgeted)}${waiting ? ', waiting to sync' : ''}`}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'Enter' || /^[0-9.\-+$\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]$/.test(e.key)) {
          e.preventDefault();
          setEditing(true, e.key === 'Enter' ? null : e.key);
        } else if (e.key === 'F2') {
          e.preventDefault();
          openFills(e.currentTarget);
        }
        // × and ÷ go on from the figure, as YNAB 4's budget cell does.
        else if (e.key === '*' || e.key === '/') {
          e.preventDefault();
          setEditing(true, `${editText(budgeted, currency) || currency.plain(0)}${e.key}`);
        }
        // A grid's arrows: ↓ ↑ to the next or previous row's figure, ← → to the next or previous month's.
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          focusNextBudgetCell(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1, false);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          focusSideBudgetCell(e.currentTarget, e.key);
        }
      }}
      title={waiting ? 'Waiting to sync' : undefined}
      className={css({
        all: 'unset',
        ...cellText,
        ...budgetBox,
        border: '1px solid transparent',
        cursor: 'text',
        color: currency.sign(budgeted) === 0 ? 'var(--d-text-2)' : 'var(--d-text)',
        // Its hover (the whole cell's, an accent edge on the card) is budget.css's.
        ':focus-visible': { borderColor: 'var(--d-focus)', boxShadow: `0 0 0 2px var(--d-accent-soft)` },
      })}
    >
      <span className="money" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {currency.format(currency.sign(budgeted) === 0 ? 0 : budgeted)}
      </span>
    </button>
  );
}

/** F2 on a budget cell, as in YNAB 4: opens the cell's fills, its chevron's menu (BudgetedMenu). */
function openFills(from: HTMLElement) {
  from.closest('[data-budgeted]')?.querySelector<HTMLElement>('[data-budgeted-menu]')?.click();
}

/** What the Budgeted field takes besides a figure. */
const CALC_HINT = 'Type a sum to work it out: 40+15, 200-35, 12*3, 90/3';

/** The Budgeted figure in its column: a plain figure at rest, with the edge of a field on hover, and a field when typed into. Its padding matches Activity's, so the figures line up. */
const budgetBox = {
  boxSizing: 'border-box' as const,
  height: 30,
  lineHeight: '28px',
  margin: 0,
  padding: '0 4px',
  borderRadius: 6,
  alignSelf: 'center',
};

/** After Enter or Tab in a budgeted cell, the next one down the same month (or up with Shift), as Actual moves. False when there is none (the first or last row). */
function focusNextBudgetCell(from: HTMLElement | null, step: 1 | -1, open = true): boolean {
  const td = from?.closest('td');
  if (!td) return false;
  // The Budgeted cell of a month sits at the same index in every row: the names come first, then three figures a month.
  const at = td.cellIndex;
  const rows = [...document.querySelectorAll<HTMLTableRowElement>('tr[data-budget-row]')];
  const here = rows.indexOf(td.parentElement as HTMLTableRowElement);
  if (here < 0) return false;
  // The next row with a figure to type in.
  const order = step === 1 ? rows.slice(here + 1) : rows.slice(0, here).reverse();
  const next = order.find((r) => r.cells[at]?.querySelector('[data-budget-cell]'));
  if (!next) return false;
  const figure = next.cells[at]?.querySelector<HTMLElement>('[data-budget-cell]');
  // Opened now, in the same step as this one closes: a frame later, a key typed in between would reach no field, and "2200"
  // would be saved as 200.
  if (open) figure?.click();
  else figure?.focus();
  return true;
}

/** ← / → from a figure: the same row's figure a month before or after (mirrored right to left), when more than one month shows. */
function focusSideBudgetCell(from: HTMLElement, key: 'ArrowLeft' | 'ArrowRight') {
  const cells = [...(from.closest('tr')?.querySelectorAll<HTMLElement>('[data-budget-cell]') ?? [])];
  const rtl = getComputedStyle(from).direction === 'rtl';
  const step = (key === 'ArrowRight') !== rtl ? 1 : -1;
  cells[cells.indexOf(from) + step]?.focus();
}
