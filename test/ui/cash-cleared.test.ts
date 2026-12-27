// A new transaction in a Cash account starts cleared, on the phone's entry sheet and the desktop's new-transaction row:
// cash has no bank to clear against. Every other account type starts uncleared. Until the person sets Cleared, it
// follows the account picked; an existing transaction keeps its own Cleared wherever it moves.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { clearsOnEntry } from '../../src/engine/edit';
import { entryReducer, initialForm } from '../../src/ui/sheets/entry/entry-form';
import { blankRow, moveRow } from '../../src/desktop/model/register';

const TODAY = '2026-12-07';

describe('clearsOnEntry', () => {
  it('is on for Cash accounts only', () => {
    expect(clearsOnEntry({ type: 'Cash' })).toBe(true);
    for (const type of ['Checking', 'Savings', 'CreditCard', 'Paypal', 'OtherAsset'])
      expect(clearsOnEntry({ type })).toBe(false);
    expect(clearsOnEntry(undefined)).toBe(false);
  });
});

describe('phone entry form', () => {
  it('starts a new transaction cleared in a Cash account and uncleared in Checking', () => {
    expect(initialForm(null, 'WALLET', TODAY, TODAY, true).cleared).toBe(true);
    expect(initialForm(null, 'CHK', TODAY, TODAY, false).cleared).toBe(false);
  });

  it('follows the account picked until the person sets Cleared', () => {
    let f = initialForm(null, 'CHK', TODAY, TODAY, false);
    f = entryReducer(f, { type: 'pickAccount', accountId: 'WALLET', target: false, clears: true });
    expect(f.cleared).toBe(true);
    f = entryReducer(f, { type: 'pickAccount', accountId: 'CHK', target: false, clears: false });
    expect(f.cleared).toBe(false);
    f = entryReducer(f, { type: 'cleared', cleared: true });
    f = entryReducer(f, { type: 'pickAccount', accountId: 'WALLET', target: false, clears: true });
    f = entryReducer(f, { type: 'pickAccount', accountId: 'CHK', target: false, clears: false });
    expect(f.cleared).toBe(true);
  });

  it("keeps an existing transaction's Cleared when it moves to a Cash account", () => {
    const original = {
      id: 'T1',
      accountId: 'CHK',
      date: TODAY,
      amount: -5,
      payee: 'Shop',
      payeeId: 'P1',
      categoryId: 'FOOD',
      memo: '',
      cleared: false,
      flag: null,
    } as unknown as Transaction;
    let f = initialForm(original, 'CHK', TODAY, TODAY, false);
    f = entryReducer(f, { type: 'pickAccount', accountId: 'WALLET', target: false, clears: true });
    expect(f.cleared).toBe(false);
  });

  it('leaves Cleared alone when the transfer target changes', () => {
    let f = initialForm(null, 'CHK', TODAY, TODAY, false);
    f = entryReducer(f, { type: 'pickAccount', accountId: 'WALLET', target: true, clears: true });
    expect(f.cleared).toBe(false);
  });
});

describe('desktop new-transaction row', () => {
  it('starts with the Cleared it is given, uncleared by default', () => {
    expect(blankRow('WALLET', TODAY, true).cleared).toBe(true);
    expect(blankRow('CHK', TODAY).cleared).toBe(false);
  });

  it('follows the account picked until the person sets Cleared', () => {
    let row = moveRow(blankRow('CHK', TODAY), 'WALLET', true);
    expect(row.cleared).toBe(true);
    row = moveRow(row, 'CHK', false);
    expect(row.cleared).toBe(false);
    row = { ...row, cleared: true, clearedSet: true };
    expect(moveRow(moveRow(row, 'WALLET', true), 'CHK', false).cleared).toBe(true);
  });
});
