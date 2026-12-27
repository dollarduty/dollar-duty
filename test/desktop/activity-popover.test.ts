// @vitest-environment happy-dom
// The Activity popover's footer once read "1 transaction · -$371.35" on a card's payment category whose one payment was
// -$785.37: its total also counts the card spending moved in, so there it is named as the column is.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import type { Budgets, BudgetView } from '../../src/engine/budget/session';
import type { Device } from '../../src/engine/prefs/device';
import { ActivityPopover } from '../../src/desktop/budget/ActivityPopover';
import { DesktopProvider } from '../../src/desktop/data/context';
import { currency } from '../support/plan';
import { act, render } from '../support/render';

const host = document.body.appendChild(document.createElement('div'));
afterEach(() => act(() => render(null, host)));

const payment = { id: 't1', date: '2026-12-03', amount: -785.37, payee: 'Payment', accountName: 'Checking', memo: '' };

async function foot(moved: { categoryId: string; name: string; amount: number }[], total: number): Promise<string> {
  const view = { currency } as unknown as BudgetView;
  const open = {
    view: () => view,
    categorySearch: () => 'Category: Visa',
    activity: () => ({ rows: [payment], amounts: {}, moved, total }),
  };
  const budgets = { opened: () => open, watch: () => () => {} } as unknown as Budgets;
  const cell = createElement(ActivityPopover, {
    month: '2026-12',
    categoryId: 'visa',
    name: 'Visa',
    amount: total,
    children: 'open',
  });
  await act(() => render(createElement(DesktopProvider, { budgets, device: {} as Device, children: cell }), host));
  await act(() => host.querySelector<HTMLElement>('a')!.click());
  return document.querySelector('.dd-activity-foot > span')!.textContent!;
}

it('names the total Activity when it counts card spending moved in', async () => {
  const said = await foot([{ categoryId: 'g', name: 'Groceries', amount: 414.02 }], -371.35);
  expect(said).toMatch(/^Activity · .*371\.35/);
});

it('counts the transactions when they are the whole total', async () => {
  expect(await foot([], -785.37)).toMatch(/^1 transaction · .*785\.37/);
});
