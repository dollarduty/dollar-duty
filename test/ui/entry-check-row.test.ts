// @vitest-environment happy-dom
// The phone sheet offers a Check Number only on a transaction that already has one: a new entry, even on a checking
// account, shows no check row and no "Next: N" shortcut. Desktop keeps its Check column.
import '../support/dom';
import { afterEach, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { act } from '../support/render';
import { openEntry } from '../support/entry-sheet';

const account = {
  id: 'CHK',
  name: 'Checking',
  onBudget: true,
  type: 'Checking',
  note: '',
  hidden: false,
  deletable: false,
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  nextCheckNumber: 1043,
  toReconcile: [],
  transactions: [],
  more: false,
};
const lists = {
  accounts: [account],
  categories: [{ id: 'FOOD', name: 'Food', group: 'Everyday', income: false }],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
  months: [],
  today: '2026-10-22',
  newTransactionAccount: 'CHK',
};
const check = {
  id: 'T1',
  accountId: 'CHK',
  accountName: 'Checking',
  state: 'synced',
  payeeId: null,
  categoryId: 'FOOD',
  transferAccountId: null,
  split: false,
  date: '2026-10-01',
  payee: '',
  category: 'Food',
  memo: null,
  amount: -5,
  cleared: false,
  reconciled: false,
  flag: null,
  checkNumber: '1042',
} as Transaction;

const sheets: Awaited<ReturnType<typeof openEntry>>[] = [];
afterEach(async () => {
  for (const s of sheets.splice(0)) await s.close();
});
const open = async (editing?: Transaction) => sheets[sheets.push(await openEntry(lists, { editing })) - 1].host;
const field = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[aria-label="Check Number"]');
const nextButton = (host: HTMLElement) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Next:'));

it('a new entry on a checking account shows no check row', async () => {
  const host = await open();
  expect(field(host)).toBeNull();
  expect(nextButton(host)).toBeUndefined();
});

it('editing a check keeps its number, and the field stays while it is cleared', async () => {
  const host = await open(check);
  expect(field(host)?.value).toBe('1042');
  await act(() => {
    const input = field(host)!;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(field(host)).not.toBeNull();
  expect(nextButton(host)).toBeUndefined();
});
