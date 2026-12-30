// @vitest-environment happy-dom
// Edit Account on the desktop: it is where an account's balance is adjusted and where it is closed or reopened, so the
// register's menu only leads to it. Drawn whole, over a budget made here.
import { act } from '../support/render';
import { click, closePage, openPage, settle } from '../support/desktop-page';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';

const account = (entityId: string, accountName: string, set: object = {}) => ({
  entityType: 'account',
  entityId,
  accountName,
  accountType: 'Checking',
  onBudget: true,
  sortableIndex: 0,
  ...set,
});
const tx = (entityId: string, accountId: string, amount: number, set: object = {}) => ({
  entityType: 'transaction',
  entityId,
  accountId,
  date: '2026-10-02',
  amount,
  payeeId: 'P1',
  categoryId: 'C1',
  cleared: 'Uncleared',
  accepted: true,
  ...set,
});
const BUDGET = [
  account('CHK', 'Checking'),
  account('VISA', 'Visa', { accountType: 'CreditCard', sortableIndex: 1 }),
  account('HOUSE', 'House', { accountType: 'OtherAsset', onBudget: false, sortableIndex: 2 }),
  account('OLD', 'Old', { hidden: true, sortableIndex: 3 }),
  // Well clear of Uncategorized's place at 0: a card that owes needs room there for the Pre-YNAB Debt group.
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 1000 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  tx('T1', 'CHK', -10),
  tx('T2', 'CHK', 50),
  tx('T3', 'VISA', -40),
  tx('T4', 'HOUSE', 100),
];

let host: HTMLElement;
const open = async (accountId: string) => {
  host = await openPage(
    BUDGET,
    createElement(AccountPage, { accountId, loanChart: () => null, scheduleEditor: () => null }),
  );
};
afterEach(closePage);

const popup = () => document.querySelector<HTMLElement>('[aria-label="Edit Account"]');
const menuItems = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((i) =>
    (i.querySelector('.k-menu-text') ?? i).textContent?.trim(),
  );
const openMenu = () => click(host.querySelector('button[aria-label="Account menu"]'));
const edit = async () => {
  await openMenu();
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent?.trim() === 'Edit account'),
  );
};
const button = (words: string, within: ParentNode | null = popup()) =>
  [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === words);
const field = (label: string) => popup()!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const type = async (input: HTMLInputElement, text: string) => {
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};
const save = async () => {
  await act(() =>
    popup()!
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  await settle();
};
const balances = () => host.querySelector('.dd-balances')?.textContent;
const rows = () => host.querySelectorAll('tr[data-split-of]:not(.line)').length;

describe('the register’s menu', () => {
  it('leads to Edit Account, without a reconcile, adjust or close of its own', async () => {
    await open('CHK');
    await openMenu();
    expect(menuItems()).toContain('Edit account');
    for (const gone of ['Reconcile', 'Adjust balance', 'Close account']) expect(menuItems()).not.toContain(gone);
  });
});

describe('the balance in Edit Account', () => {
  it('says what a changed figure adds, and Save adds it', async () => {
    await open('CHK');
    await edit();
    await type(field('Working balance'), '120');
    expect(popup()!.textContent).toMatch(/Adds a cleared adjustment of \+\D*80\.00.*, dated today\./);
    await save();
    expect(popup()).toBeNull();
    expect(rows()).toBe(3);
    expect(balances()).toContain('120.00');
  });

  it('is what is owed for a card', async () => {
    await open('VISA');
    await edit();
    expect(field('Owed now').value).toContain('40');
    await type(field('Owed now'), '55');
    await save();
    expect(balances()).toContain('55.00');
    expect(rows()).toBe(2);
  });

  it('files its adjustment by Off budget as it is saved, not as it was', async () => {
    await open('HOUSE');
    await edit();
    await click(popup()!.querySelector('input[type="checkbox"]'));
    await type(field('Working balance'), '150');
    await save();
    expect(rows()).toBe(2);
    expect([...host.querySelectorAll('button')].filter((b) => /needs? a category/.test(b.textContent ?? ''))).toEqual(
      [],
    );
  });

  it('is among what Hide amounts blurs', async () => {
    await open('CHK');
    await edit();
    expect(field('Working balance').matches('.money')).toBe(true);
  });
});

describe('closing and reopening', () => {
  it('are done from Edit Account, closing drawn as the step to think about', async () => {
    await open('CHK');
    await edit();
    expect(button('Close account')?.classList).toContain('k-btn-danger');
    await click(button('Close account'));
    expect(popup()).toBeNull();
    expect(button('Reconcile', host)).toBeUndefined();
    await edit();
    expect(popup()!.querySelector('input[aria-label="Working balance"]')).toBeNull();
    expect(button('Reopen account')?.classList).not.toContain('k-btn-danger');
    await click(button('Reopen account'));
    expect(button('Reconcile', host)).toBeDefined();
  });

  it('is where an empty closed register says to reopen it', async () => {
    await open('OLD');
    expect(host.textContent).toContain('Reopen it in Edit account to add some.');
  });
});
