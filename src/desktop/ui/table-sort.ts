// The Payees and Schedules tables keep the sort they were last given, as each register does (accounts/saved-sort.ts).
// Kept in this browser, not in the budget.
import { useState } from 'react';
import type { Sort } from '../model/sort';

const KEY = 'dd.desktop.tableSort';

/** What this browser keeps under `key`, by name; nothing when it can't be read. */
export function readSaved(key: string): Record<string, unknown> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

/** The Payees or Schedules table's sort; null (its natural order) until it is given one. */
export function useTableSort(name: 'payees' | 'schedules'): [Sort, (next: Sort) => void] {
  const [sort, setSort] = useState<Sort>(() => {
    const saved = readSaved(KEY)[name] as Partial<NonNullable<Sort>> | null | undefined;
    return typeof saved?.key === 'string' && (saved.dir === 'asc' || saved.dir === 'desc')
      ? { key: saved.key, dir: saved.dir }
      : null;
  });
  const set = (next: Sort) => {
    setSort(next);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...readSaved(KEY), [name]: next }));
    } catch {
      // Not remembered past this page; the table still shows it.
    }
  };
  return [sort, set];
}
