// @vitest-environment happy-dom
// A category's Details sheet says how the spending got there: without a target it has no Target section or Create
// Target row, while a target still shows its progress and opens its edit page. Create Target stays in the category's
// long-press menu and still opens the target page.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Month, Target, TargetProgress } from '../../src/engine/budget/model';
import { HOLD_MENU_MS } from '../../src/ui/kit';
import { CategoryTransactionsSheet } from '../../src/ui/tabs/budget/category-transactions-sheet';
import { MonthView } from '../../src/ui/tabs/budget/month-view';
import type { PlanSheet } from '../../src/ui/tabs/budget/plan-sheet';
import { category, currency, monthOf } from '../support/plan';
import { clearPhone, withBudget } from '../support/provider';

let root: HTMLElement | null = null;
afterEach(() => {
  if (root) render(null, root);
  root?.remove();
  root = null;
  for (const s of document.querySelectorAll('ios-sheet')) s.remove();
  vi.useRealTimers();
  clearPhone();
});

const text = (el: Element | null) => el?.textContent?.replace(/[\s⁨⁩]+/g, ' ').trim();
const progress = (underfunded: number): TargetProgress => ({
  need: 50,
  asks: 50,
  over: 0,
  underfunded,
  funded: 50 - underfunded,
  left: underfunded,
  percent: 40,
  state: underfunded > 0 ? 'underfunded' : 'funded',
  due: 'month',
  day: 30,
});
const monthly: Target = {
  type: 'NEED',
  amount: 45,
  cadence: 1,
  cadenceFrequency: 1,
  day: null,
  wholeAmount: true,
  targetMonth: null,
  created: '2026-10-01',
  snoozed: null,
};
const budget = { activity: () => ({ rows: [], amounts: {}, moved: [], total: 0 }), setTarget: vi.fn(async () => {}) };
const c1 = category('C1', 'Fun', 'Fun');

function mount(node: ReturnType<typeof createElement>) {
  root = document.createElement('div');
  document.body.append(root);
  render(withBudget(node), root);
  return root;
}

function details(target?: Target, startOnTarget = false) {
  const months: Month[] = [
    { ...monthOf('2026-10', { C1: [1500, 0, 1500] }), targets: target ? { C1: progress(30) } : {} },
  ];
  return mount(
    createElement(CategoryTransactionsSheet, {
      budget,
      view: { currency, months, targets: target ? { C1: target } : {}, today: '2026-10-15' },
      month: '2026-10',
      category: c1,
      startOnTarget,
      onChange: () => undefined,
      onClose: () => {},
    }),
  );
}

describe('a category’s Details sheet', () => {
  it('has no Target section or Create Target row when the category has no target', () => {
    const el = details();
    expect([...el.querySelectorAll('.ios-section-header')].map(text)).toEqual(['How spending got here']);
    expect(text(el)).not.toContain('Create Target');
    expect(text(el)).not.toContain('Target');
  });

  it('shows the target’s progress when the category has one, and opens Edit Target', async () => {
    const el = details(monthly);
    expect([...el.querySelectorAll('.ios-section-header')].map(text)).toEqual(['Target', 'How spending got here']);
    expect(text(el.querySelector('.target-row .ios-row-title'))).toBe('Set aside another $45.00 each month');
    expect(text(el.querySelector('.target-row .ios-row-subtitle'))).toBe('$30.00 more needed');
    await act(() => el.querySelector<HTMLElement>('.target-row')!.click());
    expect(el.querySelector('ios-page[heading="Edit Target"]')).not.toBeNull();
  });

  it('does not show a Create Target row on the Details sheet behind a target page opened from the menu', () => {
    const el = details(undefined, true);
    expect(el.querySelector('ios-page[heading="Create Target"]')).not.toBeNull();
    expect([...el.querySelectorAll('button')].some((b) => text(b) === 'Create Target')).toBe(false);
  });
});

describe('the category long-press menu', () => {
  const view = {
    months: [monthOf('2026-10', { C1: [1500, 0, 1500] })],
    categories: [c1],
    hiddenCategories: [],
    currency,
    today: '2026-10-15',
    targets: {},
  };
  function Host() {
    const [sheet, setSheet] = useState<PlanSheet | null>(null);
    return createElement(
      'div',
      null,
      createElement(MonthView, {
        view,
        month: '2026-10',
        prefs: { bars: false, hideAmounts: false, filter: 'all' },
        collapsed: new Set<string>(),
        onToggle: () => {},
        onChange: () => undefined,
        onSheet: setSheet,
      }),
      sheet?.kind === 'transactions' &&
        createElement(CategoryTransactionsSheet, {
          budget,
          view,
          month: sheet.month,
          category: sheet.category,
          startOnTarget: sheet.target,
          onChange: () => undefined,
          onClose: () => setSheet(null),
        }),
    );
  }
  const point = (type: string, x = 10, y = 10) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 3,
      pointerType: 'touch',
      isPrimary: true,
      button: 0,
      clientX: x,
      clientY: y,
    });

  it('keeps Create Target and reaches the target page', async () => {
    vi.useFakeTimers();
    HTMLElement.prototype.animate = () => ({ cancel() {} }) as unknown as Animation;
    const el = mount(createElement(Host));
    const row = el.querySelector<HTMLElement>('.cat-row');
    if (!row) throw new Error('no category row');
    await act(() => row.dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    const item = [...document.querySelectorAll<HTMLElement>('.hold-menu .bar-menu-item')].find(
      (b) => text(b) === 'Create Target',
    );
    if (!item) throw new Error('no Create Target menu item');
    await act(() => item.click());
    await act(() => vi.advanceTimersByTime(1));
    expect(el.querySelector('ios-page[heading="Create Target"]')).not.toBeNull();
    expect([...el.querySelectorAll('button')].some((b) => text(b) === 'Create Target')).toBe(false);
  });
});
