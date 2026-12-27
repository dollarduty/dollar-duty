// @vitest-environment happy-dom
// An account's actions, in the menu a hold on its row opens and in its open register's bar menu: which, in what order and
// groups, with which icons, and that both do the same things. A closed account can only be edited.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Account } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { createUiMemory, UiMemoryProvider } from '../../src/ui/context';
import { AccountsTab } from '../../src/ui/tabs/accounts/accounts-view';
import { withBudget } from '../support/provider';
import { act, render } from '../support/render';

type Props = Parameters<typeof AccountsTab>[0];

const account = (id: string, type: string, set: Partial<Account> = {}): Account => ({
  id,
  name: id,
  onBudget: true,
  type,
  note: '',
  hidden: false,
  deletable: false,
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  nextCheckNumber: 1,
  toReconcile: [],
  transactions: [],
  more: false,
  ...set,
});

const view = {
  path: 'Sample~1',
  loaded: true,
  accounts: [
    account('Checking', 'Checking'),
    account('Visa', 'CreditCard', { balance: -50, cleared: -50 }),
    account('House', 'Mortgage', { onBudget: false }),
  ],
  hiddenAccounts: [account('Old Visa', 'CreditCard', { hidden: true })],
  accountTotals: { onBudget: 0, offBudget: 0, all: 0, hidden: 0 },
  currency: currencyOf('en_US', 'USD', 'en_US'),
  today: '2026-12-20',
  scheduled: [],
  status: { kind: 'idle' },
  waiting: 0,
  notSent: null,
  loans: {},
  months: [],
  rules: 'ynab4',
} as unknown as Props['view'];

let host: HTMLElement;
const close = () => act(() => render(null, host));
beforeEach(() => {
  HTMLElement.prototype.animate = () => ({ cancel() {}, finished: Promise.resolve() }) as unknown as Animation;
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await close();
  host.remove();
});

/** The tab, with the register of `open` pushed. */
const show = (open: string | null) => {
  const memory = createUiMemory();
  memory.openAccount.set(view.path, open);
  const tab = createElement(AccountsTab, {
    view,
    reselect: 0,
    olderRows: () => ({ rows: [], more: false }),
    search: {
      search: () => ({ rows: [], amounts: {}, total: 0 }),
      searchSuggestions: () => [],
      registerMonths: () => ({ from: '2026-12', to: '2026-12' }),
    },
    onChange: () => undefined,
    onSettings: () => {},
  } as unknown as Props);
  return act(() => render(withBudget(createElement(UiMemoryProvider, { value: memory }, tab)), host));
};
const holdMenu = async (name: string) => {
  await show(null);
  const row = [...host.querySelectorAll('.acct')].find((r) => r.querySelector('.ios-row-label')?.textContent === name)!;
  await act(() => row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
};
const barMenu = async (name: string) => {
  await show(name);
  await act(() => host.querySelector<HTMLButtonElement>('[slot="deep-trailing"] button[aria-label="More"]')!.click());
};
const items = () => [...document.querySelectorAll<HTMLButtonElement>('.bar-menu .bar-menu-item')];
const label = (item: Element) => item.querySelector('.bar-menu-text')!.firstChild!.textContent;
const groups = () =>
  [...document.querySelectorAll('.bar-menu .bar-menu-group')].map((g) =>
    [...g.querySelectorAll('.bar-menu-item')].map(label),
  );

const IMPORT = ['Import Transactions', 'Import from Bank'];
const APP = ['Hide Amounts', 'Settings'];

it('a hold on an account: a new transaction in it, its balance, and editing it apart', async () => {
  await holdMenu('Checking');
  expect(groups()).toEqual([['Add Transaction', 'Reconcile Account', 'Adjust Balance'], ['Edit Account']]);
});

it('a hold on a card offers its payment, and on a loan its loan', async () => {
  await holdMenu('Visa');
  expect(groups()[0]).toEqual(['Add Transaction', 'Record Payment', 'Reconcile Account', 'Adjust Balance']);
  await close();
  await holdMenu('House');
  expect(groups()[0]).toEqual(['Add Transaction', 'Reconcile Account', 'Adjust Balance', 'Loan']);
});

it('an open register’s bar: the same without the new transaction, then importing, then the app’s own', async () => {
  await barMenu('Checking');
  expect(groups()).toEqual([['Reconcile Account', 'Adjust Balance', 'Edit Account'], IMPORT, APP]);
  await close();
  await barMenu('Visa');
  expect(groups()[0]).toEqual(['Record Payment', 'Reconcile Account', 'Adjust Balance', 'Edit Account']);
  await close();
  await barMenu('House');
  expect(groups()[0]).toEqual(['Reconcile Account', 'Adjust Balance', 'Loan', 'Edit Account']);
});

it('a closed account is only edited, from its register, and has no menu in the list', async () => {
  await barMenu('Old Visa');
  expect(groups()).toEqual([['Edit Account'], APP]);
  await close();
  await holdMenu('Old Visa');
  expect(groups()).toEqual([]);
});

it.each([
  ['Visa', 'Record Payment'],
  ['Visa', 'Reconcile Account'],
  ['Visa', 'Adjust Balance'],
  ['House', 'Loan'],
  ['Visa', 'Edit Account'],
])('%s: %s has one icon and opens the same sheet from both menus', async (name, action) => {
  const opened = [];
  for (const menu of [holdMenu, barMenu]) {
    await menu(name);
    const item = items().find((i) => label(i) === action)!;
    const icon = item.querySelector('path')?.getAttribute('d');
    await act(() => item.click());
    const sheet = document.querySelector('ios-sheet');
    opened.push({ icon, sheet: sheet?.getAttribute('label'), says: sheet?.textContent });
    await close();
  }
  expect(opened[0].icon).toBeTruthy();
  expect(opened[0].says).toBeTruthy();
  expect(opened[1]).toEqual(opened[0]);
});
