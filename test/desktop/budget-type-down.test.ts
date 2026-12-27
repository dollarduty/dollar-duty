// @vitest-environment happy-dom
// Typing down a column, the budget's or the register's: a key typed right after Tab, Enter or an arrow lands in the next row's field, however
// busy the browser is. The next field once opened a frame later, and "2200" typed on a slow computer was saved as 200.
import '../support/dom';
import { createElement as h } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import { act, render } from '../support/render';

const changes: Change[] = [];
vi.mock('../../src/desktop/data/context', async (original) => {
  const { currencyOf } = await import('../../src/engine/budget/model');
  return {
    ...(await original<object>()),
    useView: () => ({ currency: currencyOf('en_US', 'USD', 'en_US'), rules: 'ynab4' }),
    useChange: () => (c: Change) => {
      changes.push(c);
      return { saved: true };
    },
  };
});
vi.mock('../../src/desktop/budget/Inspector', () => ({ useInspect: () => ({ select: () => {} }) }));
const { BudgetedCell } = await import('../../src/desktop/budget/BudgetedCell');
const { openBelow } = await import('../../src/desktop/accounts/cells');

const host = document.body.appendChild(document.createElement('div'));
beforeEach(() => {
  changes.length = 0;
  // The browser is busy: no frame comes while the person types.
  vi.stubGlobal('requestAnimationFrame', () => 0);
});
afterEach(async () => {
  await act(() => render(null, host));
  vi.unstubAllGlobals();
});

const row = (id: string) =>
  h(
    'tr',
    { key: id, 'data-budget-row': '' },
    h('td', null, id),
    h('td', null, h(BudgetedCell, { month: '2026-12', categoryId: id, name: id, budgeted: 0, waiting: false })),
  );
const openField = () => host.querySelector<HTMLInputElement>('input');
const press = (key: string) =>
  act(() => void openField()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

it.each(['Tab', 'Enter', 'ArrowDown'])(
  '%s after a figure leaves the next row’s field open and its figure selected, so typing replaces it',
  async (key) => {
    await act(() => render(h('table', null, h('tbody', null, row('Rent'), row('Food'))), host));
    await act(() => host.querySelector<HTMLElement>('[data-budget-cell]')?.click());
    const first = openField();
    if (first) first.value = '11';
    await press(key);
    expect(changes).toEqual([{ budget: 11, month: '2026-12', categoryId: 'Rent' }]);
    const next = openField();
    expect(next?.getAttribute('aria-label')).toMatch(/^Food,/);
    expect([next?.selectionStart, next?.selectionEnd]).toEqual([0, next?.value.length]);
    expect(host.querySelectorAll('input')).toHaveLength(1);
  },
);

it.each([
  ['down', 'third'],
  ['up', 'first'],
] as const)('Enter in the register opens the same field a row %s before another key can come', (move, to) => {
  const opened: string[] = [];
  const table = host.appendChild(document.createElement('table'));
  table.innerHTML =
    '<tbody><tr id="first"><td data-field="outflow"></td></tr><tr id="second"><td data-field="outflow"></td></tr><tr id="third"><td data-field="outflow"></td></tr></tbody>';
  table.addEventListener('click', (e) => opened.push((e.target as HTMLElement).closest('tr')?.id ?? ''));
  const cell = table.querySelector<HTMLElement>('#second td');
  if (cell) openBelow(cell, 'outflow', move);
  table.remove();
  expect(opened).toEqual([to]);
});
