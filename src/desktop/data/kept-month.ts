// The month last used in each budget, the one the phone keeps too (engine/prefs/kept-month.ts), so either view opens on it.
import { useCallback } from 'react';
import { keepMonth, keptMonths } from '../../engine/prefs/kept-month';
import { useDevice } from './context';

/** The month kept for the budget at `path`, null for the current one, and the way to keep another. */
export function useKeptMonth(path: string, thisMonth: string): [string | null, (month: string) => void] {
  const { settings } = useDevice();
  const keep = useCallback((month: string) => keepMonth(settings, path, month, thisMonth), [settings, path, thisMonth]);
  return [keptMonths(settings)[path] ?? null, keep];
}
