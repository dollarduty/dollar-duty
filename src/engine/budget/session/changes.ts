// Who hears of the changes to the budgets on this phone: each watcher is told of each change, with the budget it was for
// and the receipts of that change. A session keeps one of these, so the screens and the other tabs' changes reach the same
// watchers.
import type { Changed, Receipt } from './types';

/** The watchers of a session's changes: `emit` tells each of them, `watch` adds one and returns the function that stops it. */
export function createChanges(): {
  emit(budget: string | null, told?: Receipt[]): void;
  watch(listener: (changed: Changed) => void): () => void;
} {
  const listeners = new Set<(changed: Changed) => void>();
  return {
    /** Tells the watchers that `budget`'s state changed, with the receipts of that change. */
    emit(budget, told = []) {
      for (const l of [...listeners]) l({ budget, told });
    },
    /** Calls `listener` with each change from now on. Returns the function that stops it. */
    watch(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
