// Closing or reloading the tab while changes still wait to sync asks first, with the browser's own "Leave site?" prompt.
// Waiting rows are drawn upright like any other (their tooltip still says "Waiting to sync"); this prompt is the warning.
import { useEffect } from 'react';
import type { BudgetView } from '../../engine/budget/session';
import { waitingWords } from '../../engine/words/receipt';

/** True when this budget, or another on this device, has changes not yet in Dropbox. */
export function hasUnsynced(view: Pick<BudgetView, 'name' | 'waiting' | 'waitingElsewhere'>): boolean {
  return waitingWords(view) !== undefined;
}

/** Holds the tab open (the browser asks "Leave site?") while anything waits to sync. */
export function useUnsyncedGuard(view: Pick<BudgetView, 'name' | 'waiting' | 'waitingElsewhere'>): void {
  const unsynced = hasUnsynced(view);
  useEffect(() => {
    if (!unsynced) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // Safari and older Chrome ask only when this is set
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsynced]);
}
