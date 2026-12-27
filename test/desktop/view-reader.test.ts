// The desktop's cells share one reading of the open budget's view a turn (data/view-reader.ts). Each cell asked the engine
// for itself, which reads the phone's record from storage to find that nothing had changed: a register redraw asked
// thousands of times (2026-12-22).
import { describe, expect, it, vi } from 'vitest';
import type { Budgets, BudgetView, OpenBudget } from '../../src/engine/budget/session';
import { viewReader } from '../../src/desktop/data/view-reader';

function budgets() {
  const watchers = new Set<() => void>();
  const watch = ((l: () => void) => {
    watchers.add(l);
    return () => watchers.delete(l);
  }) as unknown as Budgets['watch'];
  return {
    watch,
    watchers,
    emit: () => {
      for (const l of [...watchers]) l();
    },
  };
}
function openBudget() {
  let made = {} as BudgetView;
  const view = vi.fn(() => made);
  return { open: { view } as unknown as OpenBudget, view, change: () => (made = {} as BudgetView) };
}

describe('the view the cells read', () => {
  it('is read once a turn, however many ask', () => {
    const reader = viewReader(budgets());
    const { open, view } = openBudget();
    for (let i = 0; i < 1000; i++) reader.view(open);
    expect(view).toHaveBeenCalledTimes(1);
  });
  it('is the new one as soon as the budget changes, in the same turn', () => {
    const b = budgets();
    const reader = viewReader(b);
    const { open, change } = openBudget();
    const seen: BudgetView[] = [];
    reader.subscribe(() => seen.push(reader.view(open)));
    const before = reader.view(open);
    const after = change();
    b.emit();
    expect(seen).toEqual([after]);
    expect(seen[0]).toBe(after);
    expect(reader.view(open)).not.toBe(before);
  });
  it('is read afresh the next turn, for what no watcher is told of (midnight)', async () => {
    const reader = viewReader(budgets());
    const { open, change } = openBudget();
    reader.view(open);
    const after = change();
    await Promise.resolve();
    expect(reader.view(open)).toBe(after);
  });
  it('is never another budget’s', () => {
    const reader = viewReader(budgets());
    const [a, b] = [openBudget(), openBudget()];
    expect(reader.view(a.open)).not.toBe(reader.view(b.open));
  });
  it('watches the budgets once for every cell, and stops with the last', () => {
    const b = budgets();
    const reader = viewReader(b);
    const redraw = vi.fn();
    const stops = [reader.subscribe(redraw), reader.subscribe(redraw)];
    expect(b.watchers.size).toBe(1);
    b.emit();
    expect(redraw).toHaveBeenCalledTimes(2);
    for (const stop of stops) stop();
    expect(b.watchers.size).toBe(0);
  });
});
