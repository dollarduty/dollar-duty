// What a budget tells the screens as it happens, in order: the tests read it where the toast would.
import type { Receipt } from '../../src/engine/budget/session';
import type { Budget } from './one-budget';

/** Listens to every receipt the budget makes from now on. */
export function listen(budget: Pick<Budget, 'receipts'>) {
  const all: Receipt[] = [];
  const stop = budget.receipts((r) => all.push(r));
  return {
    all,
    stop,
    last: (): Receipt => all.at(-1)!,
    /** The history entry of the latest receipt that has one. */
    entry: (): string => {
      const latest = all.at(-1);
      if (!latest || !('entry' in latest)) throw new Error(`no entry in ${JSON.stringify(latest)}`);
      return latest.entry;
    },
  };
}

/** The receipt that one action makes, or undefined when it makes none. */
export function receiptOf(budget: Pick<Budget, 'receipts'>, act: () => void): Receipt | undefined {
  const all: Receipt[] = [];
  const stop = budget.receipts((r) => all.push(r));
  act();
  stop();
  return all.at(-1);
}
