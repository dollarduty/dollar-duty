// @vitest-environment happy-dom
// What a register, Payees, Schedules and Reports show while the budget is read has the loaded page's own column heads
// and tabs, so the page fills in where it stands. Each is drawn, then the page itself, and the two compared.
import { closePage, openPage } from '../support/desktop-page';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';
import { Reading } from '../../src/desktop/app/Reading';
import { PayeesPage } from '../../src/desktop/payees/PayeesPage';
import { ReportsPage } from '../../src/desktop/reports/ReportsPage';
import { SchedulesPage } from '../../src/desktop/schedules/SchedulesPage';

const BUDGET = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord', enabled: true },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: -10,
    payeeId: 'P1',
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S1',
    accountId: 'CHK',
    date: '2026-11-01',
    frequency: 'Monthly',
    amount: -5,
    payeeId: 'P1',
  },
];

afterEach(async () => {
  await closePage();
  window.location.hash = '';
});

/** What `read` sees on the placeholder for `name`, then on the page itself; a sort kept from before is on both. */
async function both<T>(name: string, page: ReactNode, read: (host: HTMLElement) => T): Promise<[T, T]> {
  const seen: T[] = [];
  for (const drawn of [createElement(Reading, { onSwitch: () => {}, page: name }), page]) {
    localStorage.setItem('dd.desktop.tableSort', JSON.stringify({ [name]: { key: 'category', dir: 'desc' } }));
    seen.push(read(await openPage(BUDGET, drawn)));
    await closePage();
  }
  return [seen[0], seen[1]];
}

const sortable = (host: HTMLElement) => ({
  heads: [...host.querySelectorAll<HTMLElement>('thead th')]
    .filter((th) => th.querySelector('.dd-sort'))
    .map((th) => [th.textContent?.trim(), th.style.width, th.getAttribute('aria-sort')]),
  cells: host.querySelector('tbody tr')?.children.length,
});

describe('while the budget is read', () => {
  it('a register has its own column heads', async () => {
    window.location.hash = '#/accounts/CHK';
    const [reading, loaded] = await both(
      'accounts',
      createElement(AccountPage, { accountId: 'CHK', loanChart: () => null, scheduleEditor: () => null }),
      (host) =>
        [...host.querySelectorAll('thead th')].map((th) => [
          th.className,
          th.textContent?.trim(),
          th.getAttribute('aria-sort'),
        ]),
    );
    expect(loaded.length).toBeGreaterThan(5);
    expect(reading).toEqual(loaded);
  });

  it('a register has its own toolbar buttons', async () => {
    window.location.hash = '#/accounts/CHK';
    const [reading, loaded] = await both(
      'accounts',
      createElement(AccountPage, { accountId: 'CHK', loanChart: () => null, scheduleEditor: () => null }),
      (host) => [...host.querySelectorAll('.dd-reg-tools .dd-tool')].map((b) => b.textContent?.trim()),
    );
    // The last is the account's menu, an icon alone.
    expect(loaded).toEqual(['Filter', 'Reconcile', 'Import', 'View', '']);
    expect(reading).toEqual(loaded);
  });

  it.each([
    { name: 'payees', page: PayeesPage },
    { name: 'schedules', page: SchedulesPage },
  ])('$name has its own column heads, sorted as it was left', async ({ name, page }) => {
    const [reading, loaded] = await both(name, createElement(page), sortable);
    expect(loaded.heads.length).toBeGreaterThan(2);
    expect(loaded.heads.map((h) => h[2])).toContain('descending');
    expect(reading).toEqual(loaded);
  });

  it('Reports has its own tabs', async () => {
    const [reading, loaded] = await both('reports', createElement(ReportsPage), (host) =>
      [...host.querySelectorAll('.dd-tab')].map((t) => t.textContent),
    );
    expect(loaded.length).toBeGreaterThan(5);
    expect(reading).toEqual(loaded);
  });
});
