// Click anywhere in a column head to sort by it: once for ascending, and each click after that turns it the other way.
// The button is for the keyboard and screen readers; its click reaches the head's own. The column the list is in shows
// its arrow always (muted while the table is in its own natural order); the others show a faint arrow under the pointer
// or the keyboard's focus. A screen reader hears aria-sort.
import type { CSSProperties } from 'react';
import type { Sort } from '../model/sort';
import { Icon } from './icons';

export { nextSort, type Sort, sortRows } from '../model/sort';

export function SortHead({
  id,
  sort,
  natural,
  onSort,
  children,
  className,
  style,
  title,
}: {
  id: string;
  title?: string;
  sort: Sort;
  /** The table's own order before any click (e.g. Payees by name, Schedules by next date), so its column shows a muted arrow too. */
  natural?: Sort;
  onSort: (key: string) => void;
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const shown = sort ? (sort.key === id ? sort : null) : natural?.key === id ? natural : null;
  const state = shown ? (sort ? 'sorted' : 'natural') : undefined;
  const dir = shown?.dir ?? 'asc';
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the button inside takes the keyboard, and its click reaches here
    <th
      className={className}
      style={style}
      title={title}
      aria-sort={shown ? (shown.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      data-sort={state}
      onClick={() => onSort(id)}
    >
      <button type="button" className="dd-sort dd-sort-head">
        {children}
        <Icon name={dir === 'asc' ? 'arrow-up' : 'arrow-down'} size={11} className="dd-sort-arrow rtl-mirror" />
      </button>
    </th>
  );
}
