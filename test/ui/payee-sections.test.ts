// @vitest-environment happy-dom
// The Payee page of the transaction sheet lists payees in lettered sections, like Contacts.
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { openEntry } from '../support/entry-sheet';

let open: Awaited<ReturnType<typeof openEntry>> | undefined;
afterEach(async () => {
  await open?.close();
  open = undefined;
});

/** The sections the Payee page shows for payees with these names. */
async function sections(list: string[]) {
  open = await openEntry({
    accounts: [
      {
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
        nextCheckNumber: 1,
        toReconcile: [],
        transactions: [],
        more: false,
      },
    ],
    categories: [],
    payees: list.map((name, i) => ({
      id: `P${i}`,
      name,
      autoFillCategoryId: null,
      autoFillMemo: '',
      autoFillAmount: 0,
      rules: [],
      used: false,
    })),
    currency: currencyOf('en_US', null, 'en_US'),
    months: [],
    today: '2026-10-22',
    newTransactionAccount: 'CHK',
  });
  return open.payeeSections();
}

describe('payees in lettered sections, like Contacts', () => {
  it('sorts within a letter, ignoring case', async () => {
    expect(await sections(['shell', 'Amazon', 'Swiggy', 'airtel'])).toEqual([
      ['A', ['airtel', 'Amazon']],
      ['S', ['shell', 'Swiggy']],
    ]);
  });
  it('files accented names under the base letter', async () => {
    expect(await sections(['Ezra', 'Émile', 'Eve'])).toEqual([['E', ['Émile', 'Eve', 'Ezra']]]);
  });
  it('puts names starting with a digit or symbol under # at the end', async () => {
    expect(await sections(['3M', 'Zomato', '@home', 'Apple'])).toEqual([
      ['A', ['Apple']],
      ['Z', ['Zomato']],
      ['#', ['@home', '3M']],
    ]);
  });
  it('orders numbers by value', async () => {
    expect(await sections(['10 Downing', '9 Lives'])).toEqual([['#', ['9 Lives', '10 Downing']]]);
  });
  it('ignores leading spaces and keeps every payee', async () => {
    const many = Array.from({ length: 500 }, (_, i) => `Z${i}`);
    expect((await sections(['  pg', ...many])).map(([letter]) => letter)).toEqual(['P', 'Z']);
    await open!.close();
    const all = await sections(many);
    expect(all[0][1]).toHaveLength(500);
  });
});
