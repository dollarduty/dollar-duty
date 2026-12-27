// @vitest-environment happy-dom
// After Save (mobile list, item 2): a saved transaction's toast shows what it changed, each category's Available as one
// figure in the Budget tab's pill, counting from what it was to the new figure; Undo counts it back. A change that moves
// no figure on screen keeps the toast's words.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BudgetView, Changed, Receipt } from '../../src/engine/budget/session';
import { currencyOf, type Month } from '../../src/engine/budget/model';
import { figuresOf, whatMoved } from '../../src/engine/budget/view';
import { Toast } from '../../src/ui/shell/toast';

const AT = '/YNAB/Home~11111111.ynab4';
const currency = currencyOf('en_US', 'USD', 'en_US');
const CATEGORIES = [
  { id: 'groc', name: '🛒 Groceries', group: 'g', income: false },
  { id: 'dine', name: '🍽️ Dining out', group: 'g', income: false },
];

/** A month with `available` by category id and Available to Budget `atb`; the rest of a Month is not read here. */
const month = (m: string, available: Record<string, number>, atb = 100): Month =>
  ({
    month: m,
    availableToBudget: atb,
    categories: Object.fromEntries(Object.entries(available).map(([id, a]) => [id, [0, 0, a]])),
  }) as unknown as Month;
const viewOf = (months: Month[]) =>
  ({ months, categories: CATEGORIES, hiddenCategories: [], rules: 'ynab4', currency }) as unknown as BudgetView;

function fakeBudget(first: Month[]) {
  let listener: ((changed: Changed) => void) | undefined;
  let view = viewOf(first);
  const undoOrRedo = vi.fn();
  return {
    budgets: {
      watch: (l: (changed: Changed) => void) => {
        listener = l;
        return () => {
          listener = undefined;
        };
      },
    },
    open: { path: AT, undoOrRedo, change: vi.fn(), view: () => view },
    /** The budget changes to `months`, and reports `r`. */
    change: (months: Month[], r: Receipt) => {
      view = viewOf(months);
      listener?.({ budget: AT, told: [r] });
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('what a change moved', () => {
  it('is the first month whose figures moved, categories in order and Available to Budget last', () => {
    const before = figuresOf(
      viewOf([
        month('2026-02', { groc: 10, dine: 5 }),
        month('2026-03', { groc: 120, dine: 26.25 }, 100),
        month('2026-04', { groc: 120, dine: 26.25 }, 100),
      ]),
    );
    const after = viewOf([
      month('2026-02', { groc: 10, dine: 5 }),
      month('2026-03', { groc: 78.5, dine: 26.25 }, 140),
      month('2026-04', { groc: 78.5, dine: 26.25 }, 140),
    ]);
    expect(whatMoved(before, after)).toEqual([
      { id: 'groc', name: '🛒 Groceries', from: 120, to: 78.5 },
      { id: null, name: 'Available to Budget', from: 100, to: 140 },
    ]);
  });

  it('is nothing when no figure moved, or moved by less than half a cent', () => {
    const before = figuresOf(viewOf([month('2026-03', { groc: 120 })]));
    expect(whatMoved(before, viewOf([month('2026-03', { groc: 120.001 })]))).toEqual([]);
  });
});

describe('the toast after a save', () => {
  it("shows the category's new Available in its pill, overspent in red, and says it once for a screen reader", async () => {
    const f = fakeBudget([month('2026-03', { groc: 120, dine: 26.25 })]);
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() =>
      f.change([month('2026-03', { groc: 120, dine: -13.75 })], {
        kind: 'recorded',
        done: 'transaction-saved',
        entry: 'h1',
      }),
    );
    expect(host.querySelector('.toast-said')?.textContent).toBe('Transaction saved. 🍽️ Dining out −$13.75');
    expect([...host.querySelectorAll('.toast-name')].map((n) => n.textContent)).toEqual(['🍽️ Dining out']);
    // The test page asks for reduced motion (support/dom.ts): the figure is the new one at once, red.
    expect(host.querySelector('.toast-pill')?.textContent).toBe('−$13.75');
    expect(host.querySelector('.toast-pill')?.classList.contains('neg')).toBe(true);
    expect(host.querySelector('.toast-action')?.textContent).toBe('Undo');
    await act(() => render(null, host));
  });

  it('counts from the old figure to the new one, its colour following the figure across zero', async () => {
    const real = globalThis.matchMedia;
    globalThis.matchMedia = (query: string) => Object.create(real(query), { matches: { value: false } });
    try {
      const f = fakeBudget([month('2026-03', { dine: 26.25 })]);
      const host = document.body.appendChild(document.createElement('div'));
      await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
      await act(() =>
        f.change([month('2026-03', { dine: -13.75 })], { kind: 'recorded', done: 'transaction-saved', entry: 'h1' }),
      );
      const pill = () => host.querySelector('.toast-pill');
      expect(pill()?.textContent).toBe('$26.25');
      expect(pill()?.classList.contains('pos')).toBe(true);
      await vi.waitFor(() => expect(pill()?.textContent).toBe('−$13.75'), { timeout: 3000 });
      expect(pill()?.classList.contains('neg')).toBe(true);
      await act(() => render(null, host));
    } finally {
      globalThis.matchMedia = real;
    }
  });

  it('counts back on Undo', async () => {
    const f = fakeBudget([month('2026-03', { groc: 78.5 })]);
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.change([month('2026-03', { groc: 120 })], { kind: 'undone', entry: 'h1' }));
    expect(host.querySelector('.toast-said')?.textContent).toBe('Undone. 🛒 Groceries $120.00');
    expect(host.querySelector('.toast-action')?.textContent).toBe('Redo');
    await act(() => render(null, host));
  });

  it('keeps its words when the save moved no figure on screen (a transfer between budget accounts)', async () => {
    const f = fakeBudget([month('2026-03', { groc: 120 })]);
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() =>
      f.change([month('2026-03', { groc: 120 })], { kind: 'recorded', done: 'transaction-saved', entry: 'h1' }),
    );
    expect(host.querySelector('.toast')?.textContent).toBe('Transaction savedUndo');
    await act(() => render(null, host));
  });
});
