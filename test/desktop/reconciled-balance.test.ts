// @vitest-environment happy-dom
// The account header's Reconciled Balance (Toolkit for YNAB's Show Reconciled Balance): reconciled transactions only,
// built on the engine's own Account.reconciled, beside Cleared/Uncleared on the desktop and the phone; pressing it
// filters the register to Is:Reconciled as the other header figures do. Read-only: nothing is written.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Account, currencyOf } from '../../src/engine/budget/model';
import type { BudgetView } from '../../src/engine/budget/session';
import { hasTerm, RECONCILED } from '../../src/engine/budget/view';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';
import { registerBalances } from '../../src/desktop/model/register';
import { AccountRegisterView } from '../../src/ui/tabs/accounts/accounts-view';
import type { Searcher } from '../../src/ui/sheets/entry/register-search';
import { currency } from '../support/plan';
import { withBudget } from '../support/provider';
import { act, render } from '../support/render';

const usd = currencyOf('en_US', 'USD', 'en_US');
const account = (id: string, cleared: number, uncleared: number, balance: number, reconciled: number): Account => ({
  id,
  name: id,
  onBudget: true,
  type: 'Checking',
  note: '',
  hidden: false,
  deletable: false,
  cleared,
  uncleared,
  balance,
  reconciled,
  lastReconciled: null,
  nextCheckNumber: 1,
  toReconcile: [],
  transactions: [],
  more: false,
});

let root: HTMLElement | null = null;
afterEach(async () => {
  const el = root;
  if (el) await act(() => render(null, el));
  el?.remove();
  root = null;
  document.body.innerHTML = '';
});

describe('the reconciled figure', () => {
  it('is the account’s own reconciled amount, and All accounts adds the open accounts’ own in whole minor units', () => {
    const accounts = [
      account('CHK', 150.5, -20.25, 130.25, 100.1),
      account('SAV', 40, 0, 40, 40),
      // 0.1 + 0.2 has float dust; rounding to the currency's digits clears it as the other totals do.
      account('CASH', 0.3, 0, 0.3, 0.1),
      account('WALLET', 0.2, 0, 0.2, 0.2),
    ];
    const view = {
      accounts,
      hiddenAccounts: [] as BudgetView['hiddenAccounts'],
      accountTotals: { onBudget: 170.75, offBudget: 0, all: 170.75, hidden: 0 },
      currency: usd,
    } as Pick<BudgetView, 'accounts' | 'hiddenAccounts' | 'accountTotals' | 'currency'>;
    expect(registerBalances(view, accounts[0])).toEqual({
      cleared: 150.5,
      uncleared: -20.25,
      working: 130.25,
      reconciled: 100.1,
    });
    expect(registerBalances(view, null)).toEqual({
      cleared: 191,
      uncleared: -20.25,
      working: 170.75,
      reconciled: 140.4,
    });
  });

  it('is the engine’s reconciled total in both YNAB4 and nYNAB math modes: reconciled transactions only', () => {
    const entities = [
      { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
      { entityId: 'CHK', entityType: 'account', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
      { entityId: 'SAV', entityType: 'account', accountName: 'Savings', onBudget: true, sortableIndex: 1 },
      {
        entityId: 'T1',
        entityType: 'transaction',
        accountId: 'CHK',
        date: '2026-10-01',
        amount: -25,
        cleared: 'Reconciled',
      },
      {
        entityId: 'T2',
        entityType: 'transaction',
        accountId: 'CHK',
        date: '2026-10-02',
        amount: 50,
        cleared: 'Cleared',
      },
      {
        entityId: 'T3',
        entityType: 'transaction',
        accountId: 'CHK',
        date: '2026-10-03',
        amount: -10,
        cleared: 'Uncleared',
      },
      {
        entityId: 'T4',
        entityType: 'transaction',
        accountId: 'SAV',
        date: '2026-10-04',
        amount: 100,
        cleared: 'Reconciled',
      },
    ] as Entity[];
    for (const rules of ['ynab4', 'nynab'] as const) {
      const view = readBudget(new Map(entities.map((e) => [e.entityId, e])), undefined, {}, '2026-10', rules);
      expect(view.accounts.find((a) => a.id === 'CHK')).toMatchObject({
        cleared: 25,
        uncleared: -10,
        balance: 15,
        reconciled: -25,
      });
      expect(view.accounts.find((a) => a.id === 'SAV')).toMatchObject({
        cleared: 100,
        uncleared: 0,
        balance: 100,
        reconciled: 100,
      });
    }
  });
});

describe('the account headers', () => {
  const fakeSearch = (queries: string[]): Searcher =>
    ({
      search: (_register: string, query: string) => {
        queries.push(query);
        return { rows: [], amounts: {}, total: 0 };
      },
      searchSuggestions: () => [],
      registerMonths: () => ({ from: '2026-10', to: '2026-10' }),
    }) as Searcher;

  it('shows Reconciled Balance on the phone beside Cleared and Uncleared, and tapping it filters to Is:Reconciled', async () => {
    const queries: string[] = [];
    const a = account('CHK', 150.5, -20.25, 130.25, 100.1);
    root = document.createElement('div');
    document.body.append(root);
    await act(() =>
      render(
        withBudget(
          createElement(AccountRegisterView, {
            account: a,
            view: { flagNames: {} },
            olderRows: () => ({ rows: [], more: false }),
            search: fakeSearch(queries),
            currency,
            today: '2026-10-18',
            onEditEntry: () => {},
            onToggleCleared: () => {},
            onDelete: () => {},
          }),
        ),
        root!,
      ),
    );
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.balance-filter')];
    expect(chips.map((b) => b.querySelector('.ios-caption')?.textContent)).toEqual([
      'Reconciled Balance',
      'Cleared',
      'Uncleared',
    ]);
    expect(chips[0].querySelector('.money-cap')?.textContent).toBe(currency.format(100.1));
    expect(chips[0].getAttribute('aria-pressed')).toBe('false');
    await act(() => chips[0].click());
    expect(queries.some((q) => hasTerm(q, RECONCILED))).toBe(true);
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
  });
});
