// The register's ticked rows: one at a time, a run with Shift, or all of them.
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { Transaction } from '../../engine/budget/model';
import { rangeBetween } from '../model/register-sort';

export function useRegisterSelection(rows: Transaction[], filterKey: string, txn: string | undefined) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(txn ? [txn] : []));
  const anchor = useRef<string | null>(null);
  /** The row a Shift+arrow run began on. */
  const keyAnchor = useRef<string | null>(null);
  const live = new Set(rows.map((r) => r.id));
  const chosen = [...selected].filter((id) => live.has(id));
  // A new search, filter, date range or account starts with nothing selected, as YNAB 4's register clears it.
  // The first run keeps a transaction the address opened selected (txn), and StrictMode's second run sees the same key.
  const filterSeen = useRef<string | null>(null);
  useEffect(() => {
    if (filterSeen.current === filterKey) return;
    const first = filterSeen.current === null;
    filterSeen.current = filterKey;
    if (first) return;
    setSelected(new Set());
    anchor.current = null;
  }, [filterKey]);
  // Shift-click ticks (or unticks) every row from the last one ticked to this, as YNAB's register does.
  const toggle = (id: string, on: boolean, range = false) => {
    const ids = range
      ? rangeBetween(
          rows.map((r) => r.id),
          anchor.current,
          id,
        )
      : [id];
    anchor.current = id;
    setSelected((s) => {
      const next = new Set(s);
      for (const i of ids) {
        if (on) next.add(i);
        else next.delete(i);
      }
      return next;
    });
  };
  // Shift+Up and Shift+Down on a cell grow the selection a row at a time, from the row the run began on (a data grid's
  // way, as YNAB 4's is); the cell below or above takes the focus.
  const extend = (e: KeyboardEvent<HTMLElement>) => {
    const cell = e.target as HTMLElement;
    if (
      !e.shiftKey ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') ||
      cell.tagName !== 'TD' ||
      !cell.dataset.field
    )
      return false;
    const id = cell.closest('tr[data-split-of]')?.getAttribute('data-split-of');
    const ids = rows.map((r) => r.id);
    const at = id ? ids.indexOf(id) : -1;
    if (!id || at < 0) return false;
    e.preventDefault();
    const to = ids[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!to) return true;
    keyAnchor.current ??= id;
    anchor.current = keyAnchor.current;
    setSelected(new Set(rangeBetween(ids, keyAnchor.current, to)));
    document
      .querySelector<HTMLElement>(`tr[data-split-of="${CSS.escape(to)}"] td[data-field="${cell.dataset.field}"]`)
      ?.focus();
    return true;
  };
  /** Ticks one row and no other. */
  const only = (id: string) => {
    anchor.current = id;
    setSelected(new Set([id]));
  };

  return {
    selected,
    /** The ticked rows on show. */
    chosen,
    all: () => setSelected(new Set(rows.map((r) => r.id))),
    clear: () => setSelected(new Set()),
    toggle,
    only,
    extend,
    /** Shift let go: the next run begins where it is. */
    endRun: () => {
      keyAnchor.current = null;
    },
  };
}

export type RegisterSelection = ReturnType<typeof useRegisterSelection>;
