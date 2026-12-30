// @vitest-environment happy-dom
// A right-click on an account in the sidebar (and Shift+F10, which sends the same) opens Edit Account, with no menu
// between.
import { act } from '../support/render';
import { closePage, openPage, settle } from '../support/desktop-page';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Sidebar } from '../../src/desktop/app/Sidebar';
import { useChange } from '../../src/desktop/data/context';
import { shortcuts } from '../../src/desktop/model/menubar';

const BUDGET = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: 40,
    payeeId: 'P1',
    cleared: 'Uncleared',
    accepted: true,
  },
];

let change: ReturnType<typeof useChange>;
/** The sidebar, and a way to change the budget from beside it, as a sync would. */
function Side() {
  change = useChange();
  return createElement(Sidebar, { route: { page: 'budget' }, onSignOut: () => {} });
}
afterEach(closePage);

const popup = () => document.querySelector<HTMLElement>('[aria-label="Edit Account"]');
const rightClick = async () => {
  const host = await openPage(BUDGET, createElement(Side));
  const row = [...host.querySelectorAll('a.dd-acct')].find((a) => a.textContent?.includes('Checking'))!;
  await act(() => row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  await settle();
};

describe('a right-click on an account in the sidebar', () => {
  it('opens Edit Account at once', async () => {
    await rightClick();
    expect(popup()).not.toBeNull();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('keeps the popup’s adjustment true to a balance that changes while it is open', async () => {
    await rightClick();
    await act(() => void change({ adjustBalance: 'CHK', balance: 10, date: '2026-10-20' }));
    await settle();
    const field = popup()!.querySelector<HTMLInputElement>('input[aria-label="Working balance"]')!;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '60');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect(popup()!.textContent).toMatch(/adjustment of \+\D*50\.00/);
  });

  it('is described that way among the keyboard shortcuts', () => {
    expect(shortcuts(true)).toContainEqual({ where: 'Sidebar', keys: '⇧F10', what: 'Edit the account' });
  });
});
