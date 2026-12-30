// @vitest-environment happy-dom
// Payees and Schedules stay sorted as they were set, when the page is left and come back to, as a register does.
import { act } from '../support/render';
import { click, closePage, openPage, settle } from '../support/desktop-page';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PayeesPage } from '../../src/desktop/payees/PayeesPage';
import { SchedulesPage } from '../../src/desktop/schedules/SchedulesPage';

const schedule = (entityId: string, payeeId: string, date: string, amount: number) => ({
  entityType: 'scheduledTransaction',
  entityId,
  accountId: 'CHK',
  date,
  frequency: 'Monthly',
  amount,
  payeeId,
});
const BUDGET = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'payee', entityId: 'P1', name: 'Alpha', enabled: true },
  { entityType: 'payee', entityId: 'P2', name: 'Beta', enabled: true },
  schedule('S1', 'P1', '2026-11-01', -5),
  schedule('S2', 'P2', '2026-12-01', -50),
];

afterEach(closePage);

describe.each([
  { name: 'Payees', page: PayeesPage, head: 'Name' },
  { name: 'Schedules', page: SchedulesPage, head: 'Amount' },
])('$name', ({ page, head }) => {
  it('stays sorted as it was set after the page is left', async () => {
    let show: (on: boolean) => void = () => {};
    function Leaving() {
      const [on, setOn] = useState(true);
      show = setOn;
      return on ? createElement(page) : null;
    }
    const host = await openPage(BUDGET, createElement(Leaving));
    const names = () => [...host.querySelectorAll('tbody tr')].map((tr) => tr.firstElementChild?.textContent);
    const goTo = async (on: boolean) => {
      await act(() => show(on));
      await settle();
    };
    expect(names()).toEqual(['Alpha', 'Beta']);
    await click(
      [...host.querySelectorAll('thead th')].find((th) => th.textContent?.trim() === head)?.querySelector('button'),
    );
    expect(names()).toEqual(['Beta', 'Alpha']);
    await goTo(false);
    await goTo(true);
    expect(names()).toEqual(['Beta', 'Alpha']);
  });
});
