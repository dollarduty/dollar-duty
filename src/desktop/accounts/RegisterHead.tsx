// The register's column heads: each sorts by its column, and the first ticks every row.
import type { RegisterColumn, RegisterSort } from '../model/register-sort';
import { sortedBy } from '../model/register-sort';
import { Icon, SortHead } from '../kit';
import { ClearedMark } from './ClearedMark';
import type { drawn } from './columns';
import type { RegisterSelection } from './use-register-selection';

interface HeadProps {
  all: boolean;
  columns: ReturnType<typeof drawn>;
  sort: RegisterSort;
  onSort: (sort: RegisterSort) => void;
  selection: Pick<RegisterSelection, 'chosen' | 'all' | 'clear'>;
  /** How many rows there are to tick. */
  count: number;
  amountWidth: string;
}

export function RegisterHead({ all, columns, sort, onSort, selection, count, amountWidth }: HeadProps) {
  const ticked = selection.chosen.length;
  const sortBy = (key: string) => onSort(sortedBy(sort, key as RegisterColumn));
  const sortOf = { key: sort.key, dir: sort.dir };
  return (
    <thead>
      <tr>
        {/* The first and last columns widen by the page's gutter where the table meets the page's edges (chrome.css --dd-edge). */}
        <th style={{ width: 'calc(36px + var(--dd-edge, 0px))' }}>
          <input
            type="checkbox"
            aria-label="Select all"
            ref={(el) => {
              if (el) el.indeterminate = ticked > 0 && ticked < count;
            }}
            checked={count > 0 && ticked === count}
            onChange={(e) => (e.target.checked ? selection.all() : selection.clear())}
          />
        </th>
        {/* The review mark's own column, as new YNAB's: headed by its "i", each row for review's mark in it (ReviewMark.tsx). */}
        {/* Named in hidden text, not aria-label: a header's name is its text (axe empty-table-header). */}
        <th className="dd-info-col" title="Needs review">
          <Icon name="info-fill" size={16} />
          <span className="dd-visually-hidden">Needs review</span>
        </th>
        {/* The flag's own column, as new YNAB's: headed by the pennant, each row's flag in it (FlagMenu.tsx). */}
        {columns.flag && (
          <SortHead id="flag" sort={sortOf} onSort={sortBy} className="dd-flag-col" title="Flag">
            <Icon name="flag" size={16} className="dd-pennant" />
            <span className="dd-visually-hidden">Flag</span>
          </SortHead>
        )}
        {all && (
          <SortHead id="account" sort={sortOf} onSort={sortBy} style={{ width: 'max(10%, 6rem)' }}>
            Account
          </SortHead>
        )}
        {/* Room for a schedule's date and its repeat mark after it (ScheduledRows.tsx), as YNAB's Date column has. */}
        <SortHead id="date" sort={sortOf} onSort={sortBy} style={{ width: '7.25rem' }}>
          Date
        </SortHead>
        {columns.check && (
          <SortHead id="check" sort={sortOf} onSort={sortBy} style={{ width: '8.125rem' }}>
            Check Number
          </SortHead>
        )}
        {/* Payee and Category widths are register.css's: wider once the window has room to spare. */}
        <SortHead id="payee" sort={sortOf} onSort={sortBy} className={all ? 'col-payee all' : 'col-payee'}>
          Payee
        </SortHead>
        <SortHead id="category" sort={sortOf} onSort={sortBy} className={all ? 'col-category all' : 'col-category'}>
          Category
        </SortHead>
        {columns.memo && (
          <SortHead id="memo" sort={sortOf} onSort={sortBy}>
            Memo
          </SortHead>
        )}
        {/* Both as wide as the longest figure either holds (amountColumnWidth): a figure is never cut, the two never
            differ, and Payee and Category get the rest. */}
        <SortHead id="outflow" sort={sortOf} onSort={sortBy} className="num" style={{ width: amountWidth }}>
          Outflow
        </SortHead>
        <SortHead
          id="inflow"
          sort={sortOf}
          onSort={sortBy}
          className="num"
          style={{
            width: columns.balance || columns.cleared ? amountWidth : `calc(${amountWidth} + var(--dd-edge, 0px))`,
          }}
        >
          Inflow
        </SortHead>
        {columns.balance && (
          <th className="num" style={{ width: columns.cleared ? '9.375rem' : 'calc(9.375rem + var(--dd-edge, 0px))' }}>
            Running Balance
          </th>
        )}
        {columns.cleared && (
          <SortHead
            id="cleared"
            sort={sortOf}
            onSort={sortBy}
            style={{ width: 'calc(44px + var(--dd-edge, 0px))', textAlign: 'center' }}
          >
            <ClearedMark cleared={false} heading />
          </SortHead>
        )}
      </tr>
    </thead>
  );
}
