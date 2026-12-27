// The budget's categories in the register's table: a master category's band, its categories under it, and each shown
// month's Budgeted, Activity and Available beside the names, each month a column group of its own, a solid line at its end.
// The header is the table's own sticky <thead>, so the browser's table layout lines it up with the columns and nothing
// is measured: the page's corner over the names, each month's card (monthHead) over
// its three columns, and the columns' names. The table lays these out; the page makes them. The month strip is in the
// title bar (BudgetPage).
// Every number is the engine's, or a master category's sum (model/budget-grid.ts). Budgeted is typed into in place,
// Activity opens its transactions, Available opens the balance menu, and a name drags to reorder (drag.ts). The names
// and figures keep the attributes the page and its tests find.
import { BUDGETED_WORD_KEY } from '../model/reading-skeleton';
import { type CSSProperties, Fragment, type ReactNode, useEffect, useRef } from 'react';
import { css } from '@emotion/css';
import {
  type Category,
  type CategoryGroup,
  type Month,
  MONEY_WORDS,
  type Rules,
  UNCATEGORIZED,
} from '../../engine/budget/model';
import { columnWidths, monthTense, pastShown, tableMinWidth } from '../model/budget-grid';
import { NewNameField } from './CategoryNames';
import { markCellOf, watchCutFigures } from './cut-figure';
import { EmptyMonths, GroupBody, HiddenBody, UncategorizedBody } from './GroupBodies';
import { AllPick } from './PickBoxes';
import { MONEY } from './table-look';
import { useHeadLift } from './use-head-lift';

/**
 * The months gone by, beside others (model/budget-grid.ts pastShown): a record, read to compare, so their figures step
 * back into the secondary ink and their pills lose their fill. Overspent keeps its red, so it is still found looking back,
 * and a cell being edited is in full ink again. They always lead the shown months, so their cells are the row's first
 * `past` months' (after the names' cell), whatever row draws them. The month card's Available to Budget is budget.css's.
 */
const pastInk = (past: number) => css`
  & > tbody > tr > td.num:nth-child(-n + ${1 + MONEY * past}):not(:focus-within),
  & > tbody > tr > td.num:nth-child(-n + ${1 + MONEY * past}):not(:focus-within) * {
    color: var(--d-text-2);
  }
  & > tbody > tr > td.num:nth-child(-n + ${1 + MONEY * past}):not(:focus-within) .dd-avail {
    background-color: transparent;
  }
  & > tbody > tr > td.num:nth-child(-n + ${1 + MONEY * past}):not(:focus-within) :is(.dd-avail.neg, .dd-avail.neg *) {
    color: var(--d-neg-text);
  }
  /* In dark overspent keeps its pill too: bare, its red is close to the coral accent (budget.css, a red figure in dark). */
  :root[data-theme='dark'] & > tbody > tr > td.num:nth-child(-n + ${1 + MONEY * past}):not(:focus-within) .dd-avail.neg {
    background-color: var(--d-neg-bg);
  }
`;

export function CategoryTable({
  rules,
  groups,
  uncategorized,
  hidden,
  hiddenOpen,
  onToggleHidden,
  months,
  thisMonth,
  figure,
  names,
  bars,
  collapsed,
  onToggle,
  addingGroup,
  groupNames,
  onAddGroup,
  onCloseNewGroup,
  fresh,
  onReveal,
  corner,
  cornerActions,
  rowsControl,
  search,
  monthHead,
  empty,
}: {
  /** The budget's rules, whose word the Budgeted column takes (new YNAB's Assigned). */
  rules?: Rules;
  /** Today's month (yyyy-mm): beside it, months gone by step back and months ahead draw Available to Budget as this month does. */
  thisMonth: string;
  groups: CategoryGroup[];
  /** Whether to list the Uncategorized row first (model/budget-grid.ts showsUncategorized), so the rows add up to the header. */
  uncategorized: boolean;
  hidden: Category[];
  /** Whether the hidden categories are listed under their group's row; the row itself, with its totals, always shows. */
  hiddenOpen: boolean;
  /** The row's arrow: lists or stops listing them; ⌥-clicked, every group, as any group's arrow. */
  onToggleHidden: (every?: boolean) => void;
  months: Month[];
  /** Each figure column's width in pixels, on average (model/budget-grid.ts figureWidth); the names take the rest. */
  figure: number;
  /** The names column's least width (model/budget-grid.ts namesWidth). */
  names: number;
  bars: boolean;
  collapsed: Set<string>;
  /** Opens or shuts a group; with every (⌥-click), all of them. */
  onToggle: (id: string, every?: boolean) => void;
  addingGroup: boolean;
  /** Every group's name, the ones filtered away too: a new group's name must differ from them all. */
  groupNames: readonly string[];
  onAddGroup: (name: string) => boolean;
  onCloseNewGroup: () => void;
  /** The group just added, lit for a moment so the eye finds it. */
  fresh: string | null;
  /** Clears a search or filter, so a category about to be added isn't filtered out of sight. */
  onReveal: () => void;
  /** What sits over the names beside the month cards: the search and the filter. */
  corner: ReactNode;
  /** What leads the names' column head, under the line: Expand or Collapse all, in the chevrons' column. */
  cornerActions: ReactNode;
  /** What ends the names' column head: the progress bars' on and off. */
  rowsControl?: ReactNode;
  /** What sits in the corner over the names before its line: the page heading and status, unseen. */
  search: ReactNode;
  /** Each month's card, over its three columns. */
  monthHead: (m: Month) => ReactNode;
  /** Drawn as one full-width row under the header when there is nothing else to list. */
  empty?: ReactNode;
}) {
  const words = MONEY_WORDS[rules ?? 'ynab4'];
  // Kept for the placeholder shown while the budget is read (app/Reading.tsx), which can then use this word, not a bar.
  useEffect(() => {
    try {
      localStorage.setItem(BUDGETED_WORD_KEY, words.budgeted);
    } catch {
      // Storage is blocked: the placeholder draws a bar.
    }
  }, [words.budgeted]);
  const cols = 1 + months.length * MONEY;
  const head = useHeadLift();
  const past = pastShown(months, thisMonth);
  // A figure wider than its column is cut at its end and fades there (cut-figure.ts): marked as the table changes, and
  // again for a cell under the pointer or the keyboard, where an Assigned figure has less room (once that style is in).
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => (table.current ? watchCutFigures(table.current) : undefined), []);
  const remark = (e: { target: EventTarget | null }) => {
    const at = e.target;
    requestAnimationFrame(() => markCellOf(at));
  };
  return (
    <table
      ref={table}
      className={`dd-register dd-budget${past ? ` ${pastInk(past)}` : ''}`}
      data-months={months.length}
      style={{ minWidth: tableMinWidth(months.length, figure, names) } as CSSProperties}
      onPointerOver={remark}
      onPointerOut={remark}
      onFocus={remark}
      onBlur={remark}
    >
      {/* The names take the room the figures leave. Each month is a column group, so a screen reader knows its columns. */}
      <colgroup>
        <col />
      </colgroup>
      {months.map((m) => (
        <colgroup key={m.month}>
          {columnWidths(figure).map((width, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a month's columns are fixed by position and never reorder.
            <col key={i} style={{ width }} />
          ))}
        </colgroup>
      ))}
      <thead ref={head} className="dd-head">
        <tr className="dd-head-cards">
          {/* Over the names, the corner (the page heading in it too, unseen); over each month, its card. The corner and the
              cards are the table's toolbars, not column heads: plain cells, so a screen reader names each figure's
              column by its own head (Assigned, Activity, Available), not by every control above it. */}
          <td className="dd-corner">
            {search}
            {corner}
          </td>
          {months.map((m) => (
            <td
              key={m.month}
              colSpan={MONEY}
              className="dd-month-head"
              data-month={m.month}
              data-tense={months.length > 1 ? monthTense(m.month, thisMonth) : undefined}
            >
              {monthHead(m)}
            </td>
          ))}
        </tr>
        <tr className="dd-head-names">
          {/* The names' own column head, as new YNAB's: Expand or Collapse all in the chevrons' column, a box that picks
              every category listed, then the column's name, level with Budgeted, Activity and Available. */}
          <th scope="col" aria-label="Category" className="dd-corner-actions">
            <div className="dd-names-head">
              {cornerActions}
              <span className="dd-pick-slot">
                {/* Uncategorized Transactions too, when it is listed, as YNAB's box ticks it. */}
                <AllPick
                  ids={[
                    ...(uncategorized ? [UNCATEGORIZED] : []),
                    ...groups.flatMap((g) => g.categories.map((c) => c.id)),
                  ]}
                />
              </span>
              <span className="dd-col-label">Category</span>
              {rowsControl}
            </div>
          </th>
          {months.map((m) => (
            <Fragment key={m.month}>
              <ColumnHead label={words.budgeted} className="m-start" />
              <ColumnHead label="Activity" />
              <ColumnHead label="Available" className="m-end" />
            </Fragment>
          ))}
        </tr>
      </thead>
      {empty && (
        <tbody>
          <tr className="dd-empty-row">
            <td colSpan={cols}>{empty}</td>
          </tr>
        </tbody>
      )}
      {uncategorized && <UncategorizedBody months={months} />}
      {/* Where the new group will be: YNAB 4 puts it before the budget's first own group (fields.ts addMaster), so after Uncategorized. */}
      {addingGroup && (
        <tbody>
          <tr className="dd-cat dd-new-group-row">
            <td className="dd-name">
              <NewNameField kind="group" taken={groupNames} onAdd={onAddGroup} onClose={onCloseNewGroup} />
            </td>
            <EmptyMonths months={months} />
          </tr>
        </tbody>
      )}
      {groups.map((g) => (
        <GroupBody
          key={g.id}
          group={g}
          months={months}
          bars={bars}
          fresh={g.id === fresh}
          onReveal={onReveal}
          collapsed={collapsed.has(g.id)}
          onToggle={(every) => onToggle(g.id, every)}
        />
      ))}
      {/* As YNAB lists it: always last with its totals, so the groups add up to the header; opened, its categories. */}
      {hidden.length > 0 && (
        <HiddenBody categories={hidden} months={months} collapsed={!hiddenOpen} onToggle={onToggleHidden} />
      )}
    </table>
  );
}

/**
 * A column's name over its column: Budgeted (Assigned on new YNAB's rules), Activity and Available. The table has no
 * totals of the month: the inspector's month summary says them.
 */
function ColumnHead({ label, className = '' }: { label: string; className?: string }) {
  return (
    <th scope="col" className={`num dd-col-head ${className}`}>
      <span className="dd-col-label">{label}</span>
    </th>
  );
}
