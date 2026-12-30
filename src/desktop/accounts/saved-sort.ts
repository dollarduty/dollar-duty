// Each register keeps the sort it was last given, as YNAB 4 keeps an account's (accountViewState.savedSettings.mainGridSort).
// Kept in this browser beside the register's columns (columns.ts), not in the budget.
import { useState } from 'react';
import { NEWEST_FIRST, type RegisterSort, validSort } from '../model/register-sort';
import { readSaved } from '../ui/table-sort';

const KEY = 'dd.desktop.registerSort';

/** A register's sort, and a way to change it; newest first until it is given another. */
export function useRegisterSort(register: string): [RegisterSort, (next: RegisterSort) => void] {
  const [saved, setSaved] = useState(() => readSaved(KEY));
  const set = (next: RegisterSort) => {
    const all = { ...saved, [register]: next };
    setSaved(all);
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      // Not remembered past this page; the register still shows it.
    }
  };
  return [validSort(saved[register]) ?? NEWEST_FIRST, set];
}
