// @vitest-environment happy-dom
// The phone's account register puts its transactions near the top of the screen, as Google Pay and Wallet do: the
// account's actions (Reconcile, Adjust, Edit, Import) are in its bar's ⋯ menu, not a stack of rows over the list; the
// Scheduled Transactions group folds to one band, folded at first; and the rows go by month, each with its own date,
// in place of a band for every day.
import '../support/dom';
import { render } from '../support/render';
import { act, createElement } from 'react';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Currency, Scheduled, Transaction } from '../../src/engine/budget';
import { ScheduledSection } from '../../src/ui/sheets/entry/scheduled-section';
import { byMonth, rowDay } from '../../src/ui/kit/days';
import { regDetail } from '../../src/ui/tabs/accounts/accounts-view';

const read = (file: string) => readFileSync(`${process.cwd()}/${file}`, 'utf8');

describe('the register', () => {
  it("has no rows of account actions over its transactions; they are in the pushed page's bar menu", () => {
    const view = read('src/ui/tabs/accounts/accounts-view.tsx');
    expect(view).not.toMatch(/className="ios-row tinted" onClick=\{onReconcile\}/);
    expect(view).toMatch(/<div slot="deep-trailing">\s*<BarActions/);
    for (const action of ['Reconcile Account', 'Adjust Balance', 'Edit Account', 'Import Transactions']) expect(view).toContain(`label: '${action}'`);
    expect(read('src/ui/kit/nav-stack.ts')).toContain('<slot name="deep-trailing"></slot>');
  });

  it('draws Cleared and Uncleared as the filter chips they are', () => {
    expect(read('src/ui/tabs/accounts/accounts-view.tsx')).toContain('className={`spend-filter balance-filter ');
  });

  it('goes by month, the current one too, each row dated', () => {
    const rows = [{ date: '2026-12-01' }, { date: '2026-12-01' }, { date: '2026-11-29' }, { date: '2025-11-02' }];
    expect(byMonth(rows).map((m) => [m.month, m.items.length])).toEqual([
      ['2026-12', 2],
      ['2026-11', 1],
      ['2025-11', 1],
    ]);
    expect(rowDay('2026-12-11', '2026-12-11', 'en-US')).toBe('Today');
    expect(rowDay('2026-12-10', '2026-12-11', 'en-US')).toBe('Yesterday');
    expect(rowDay('2026-12-01', '2026-12-11', 'en-US')).toBe('Dec 1');
    expect(rowDay('2026-12-01', '', 'en-US')).toBe('Dec 1');
  });

  it("never starts a row's second line with a separator when it has no category", () => {
    const t = { category: '', review: true, memo: '', state: undefined } as unknown as Transaction;
    expect(regDetail(t)).toBe('Needs review');
    expect(regDetail({ ...t, category: 'Groceries', memo: 'milk' })).toBe('Groceries · Needs review · milk');
  });
});

describe('the Scheduled Transactions band', () => {
  const s = (id: string, date: string) => ({ id, accountId: 'CHK', accountName: 'Checking', date, frequency: 'Monthly', amount: -5, payee: 'Gym', category: '', memo: '', flag: null }) as unknown as Scheduled;
  const currency = { sign: (n: number) => Math.sign(n), date: (d: string) => d } as unknown as Currency;
  const draw = (items: Scheduled[]) => {
    document.body.innerHTML = '<div id="app"></div>';
    act(() => render(createElement(ScheduledSection, { items, currency, money: String, today: '2026-12-11', onOpen: () => {} }), document.getElementById('app')!));
  };
  beforeEach(() => localStorage.clear());

  it('starts folded, saying when the next one comes, and unfolds from its band', () => {
    draw([s('a', '2026-12-20'), s('b', '2026-12-15')]);
    const band = document.querySelector('button.acct-group')!;
    expect(band.getAttribute('aria-expanded')).toBe('false');
    expect(band.textContent).toContain('Next 2026-12-15');
    // Folded rows stay mounted (Collapse keeps an edit in progress) but sit in a closed fold, hidden.
    const shown = () => [...document.querySelectorAll('.scheduled-row')].filter((r) => !r.closest('.ios-collapse.closed'));
    expect(document.querySelectorAll('.scheduled-row')).toHaveLength(2);
    expect(shown()).toHaveLength(0);
    act(() => (band as HTMLButtonElement).click());
    expect(shown()).toHaveLength(2);
    expect(localStorage.getItem('dd.phone.scheduledFolded')).toBe('0');
  });

  it('says how many are due when any are', () => {
    draw([s('a', '2026-12-11'), s('b', '2026-12-01'), s('c', '2027-01-01')]);
    expect(document.querySelector('.scheduled-when')!.textContent).toBe('2 due');
  });
});
