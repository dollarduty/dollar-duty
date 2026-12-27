// The open budget's view, read once however many components ask. OpenBudget.view() is the same object until something
// changes, but finding that out reads the phone's record from storage each time, and every figure on a page asks: a
// register of 450 rows asked thousands of times a redraw. One watcher drops the reading when a budget changes; the end of
// the turn drops it too, so what no watcher is told of (midnight) is still read at the next redraw.
import type { BudgetReading, Budgets, BudgetView } from '../../engine/budget/session';

export interface ViewReader {
  subscribe: (redraw: () => void) => () => void;
  view: (open: BudgetReading) => BudgetView;
}

export function viewReader(budgets: Pick<Budgets, 'watch'>): ViewReader {
  const redraws = new Set<() => void>();
  let stop: (() => void) | null = null;
  let kept: { open: BudgetReading; view: BudgetView } | null = null;
  return {
    subscribe(redraw) {
      // Its own function, so the same `redraw` given twice is told twice and let go once each.
      const told = () => redraw();
      redraws.add(told);
      stop ??= budgets.watch(() => {
        kept = null;
        for (const r of [...redraws]) r();
      });
      return () => {
        redraws.delete(told);
        if (redraws.size) return;
        stop?.();
        stop = null;
      };
    },
    view(open) {
      if (kept?.open === open) return kept.view;
      const reading = { open, view: open.view() };
      kept = reading;
      queueMicrotask(() => {
        if (kept === reading) kept = null;
      });
      return reading.view;
    },
  };
}
