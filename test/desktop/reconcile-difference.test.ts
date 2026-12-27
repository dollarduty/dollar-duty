// @vitest-environment happy-dom
// Reconcile's "needs +$0.30 to match": the plus once sat outside the figure's isolation, so right to left it was drawn
// after the digits. A sign and its figure are one money element.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import type { Account } from '../../src/engine/budget/model';
import type { Budgets, BudgetView } from '../../src/engine/budget/session';
import type { Device } from '../../src/engine/prefs/device';
import { ReconcilingMessage } from '../../src/desktop/accounts/Reconcile';
import { DesktopProvider } from '../../src/desktop/data/context';
import { currency } from '../support/plan';
import { act, render } from '../support/render';

const host = document.body.appendChild(document.createElement('div'));
afterEach(() => act(() => render(null, host)));

it('draws the plus inside the figure it belongs to', async () => {
  const view = { currency, today: '2026-12-20' } as unknown as BudgetView;
  const open = { view: () => view };
  const budgets = { opened: () => open, watch: () => () => {} } as unknown as Budgets;
  const account = {
    id: 'a',
    name: 'Checking',
    type: 'Checking',
    reconciled: 100,
    toReconcile: [],
    uncleared: [],
  } as unknown as Account;
  const none = () => {};
  const bar = createElement(ReconcilingMessage, {
    account,
    statement: { date: '2026-12-20', balance: 100.3 },
    onClear: none,
    onFinish: none,
    onAdjust: none,
    onExit: none,
  });
  await act(() => render(createElement(DesktopProvider, { budgets, device: {} as Device, children: bar }), host));
  const figures = [...host.querySelectorAll('.money')].map((m) => m.textContent?.replace(/[\u2066-\u2069]/g, ''));
  expect(figures).toContain('+$0.30');
});
