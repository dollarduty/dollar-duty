// @vitest-environment happy-dom
// A tab tapped while it is on show (the shell counts these taps in `reselect`): Activity's list goes to its top, and
// Accounts and Reports go back a page. Opening a tab is no such tap, however many there were before.
import '../support/dom';
import { type ComponentType, createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BudgetView } from '../../src/engine/budget/session';
import { currencyOf } from '../../src/engine/core/currency';
import { IosNavStack } from '../../src/ui/kit';
import { AccountsTab } from '../../src/ui/tabs/accounts/accounts-view';
import { ActivityTab } from '../../src/ui/tabs/activity/activity-view';
import { ReportsTab } from '../../src/ui/tabs/reports/reports-view';
import { withBudget } from '../support/provider';
import { act, render } from '../support/render';

// Before the budget is read each tab already answers to its tap.
const view = {
  path: 'Sample~1',
  loaded: false,
  months: [],
  activity: [],
  activityMore: false,
  uncleared: [],
  review: [],
  unsent: [],
  sent: [],
  currency: currencyOf('en_US', 'USD', 'en_US'),
  accounts: [],
  hiddenAccounts: [],
  accountTotals: { onBudget: 0, offBudget: 0, all: 0, hidden: 0 },
  categories: [],
  hiddenCategories: [],
  payees: [],
  hiddenPayees: [],
  scheduled: [],
  loans: {},
  today: '2026-12-20',
  status: { kind: 'idle' },
  waiting: 0,
  notSent: null,
} as unknown as BudgetView;

let host: HTMLElement;
const close = () => act(() => render(null, host));
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await close();
  host.remove();
  vi.restoreAllMocks();
});

const show = (tab: unknown, reselect: number) =>
  act(() =>
    render(
      withBudget(
        createElement(tab as ComponentType<Record<string, unknown>>, {
          view,
          reselect,
          olderRows: () => ({ rows: [], more: false }),
          search: {
            search: () => null,
            searchSuggestions: () => [],
            registerMonths: () => ({ from: '2026-12', to: '2026-12' }),
          },
          places: new Map(),
          categories: new Set(),
          onSettings: () => {},
        }),
      ),
      host,
    ),
  );

it.each([
  ['Accounts', AccountsTab],
  ['Reports', ReportsTab],
])('%s goes back a page, once for each tap', async (_name, tab) => {
  // Accounts draws the stack its tap goes back in once the budget is read.
  const pop = vi.spyOn(IosNavStack.prototype, 'pop').mockImplementation(() => undefined as never);
  view.loaded = tab === AccountsTab;
  await show(tab, 3);
  await show(tab, 3);
  expect(pop).not.toHaveBeenCalled();
  await show(tab, 4);
  expect(pop).toHaveBeenCalledTimes(1);
  await show(tab, 4);
  expect(pop).toHaveBeenCalledTimes(1);
  view.loaded = false;
});

it.each([
  [true, 'auto'],
  [false, 'smooth'],
])('Activity scrolls to its top; with less motion asked for (%s) it goes there %s', async (less, behavior) => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((query) => ({ matches: less, media: query }) as MediaQueryList);
  await show(ActivityTab, 3);
  const page = host.querySelector('ios-page')!;
  const scrollTo = vi.fn();
  page.scrollTo = scrollTo;
  await show(ActivityTab, 3);
  expect(scrollTo).not.toHaveBeenCalled();
  await show(ActivityTab, 4);
  expect(scrollTo.mock.calls).toEqual([[{ top: 0, behavior }]]);
});
