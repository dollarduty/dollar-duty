// The status each budget on this phone last had: a sync's or a save's outcome, as the screens show it. Setting one tells
// the watchers of that budget; forgetting one tells nobody.
import type { Status } from './types';

/** A budget's status as the screens show it: its kind and problem, without when its last sync finished. */
type BudgetStatus = Omit<Status, 'lastSync'>;

/** The statuses of the budgets on this phone. `emit` tells the watchers of a budget that its state changed. */
export function createStatuses(emit: (budget: string) => void) {
  const statuses = new Map<string, BudgetStatus>();
  return {
    get: (at: string): BudgetStatus | undefined => statuses.get(at),
    /** Keeps `next` as `at`'s status and tells the watchers of it. */
    set(at: string, next: BudgetStatus) {
      statuses.set(at, next);
      emit(at);
    },
    /** Forgets `at`'s status, without telling anyone. */
    delete: (at: string) => void statuses.delete(at),
    /** Forgets every status, without telling anyone. */
    clear: () => statuses.clear(),
    all: () => statuses,
  };
}
