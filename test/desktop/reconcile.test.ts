// Reconciling from the register: the sums the phone's reconcile sheet shows, and the change Finish sends, which the
// engine applies as desktop's Finish Reconciling.
import { describe, expect, test } from 'vitest';
import type { Account } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { clearedThrough, reconcileChange, reconcileDifference, statementBalance } from '../../src/engine/edit';

const usd = currencyOf('en_US', 'USD', 'en_US');
const account = {
  type: 'Checking',
  reconciled: 100,
  toReconcile: [
    ['2026-10-01', -20.1],
    ['2026-10-20', 50],
    ['2026-11-02', -0.2],
  ],
} as unknown as Account;

describe('reconciling', () => {
  test('the cleared balance through the statement date, without float drift', () => {
    expect([
      clearedThrough(account, '2026-09-30', usd),
      clearedThrough(account, '2026-10-01', usd),
      clearedThrough(account, '2026-11-30', usd),
    ]).toEqual([100, 79.9, 129.7]);
    expect(clearedThrough(account, '2026-10-31', usd)).toBe(129.9);
  });

  test('the difference, and a liability entered as what is owed', () => {
    expect(reconcileDifference(account, { date: '2026-10-31', balance: 129.9 }, usd)).toBe(0);
    expect(reconcileDifference(account, { date: '2026-11-30', balance: 130 }, usd)).toBe(0.3);
    expect(statementBalance({ type: 'CreditCard' } as Account, 250, false)).toBe(-250);
    expect(statementBalance({ type: 'CreditCard' } as Account, 20, true)).toBe(20);
    expect(statementBalance({ type: 'Checking' } as Account, -5, false)).toBe(-5);
  });

  test('Finish sends desktop’s reconcile, with the adjustment only when asked', () => {
    expect(reconcileChange('A', '2026-10-31', 129.9, false)).toEqual({
      reconcile: 'A',
      date: '2026-10-31',
      balance: 129.9,
    });
    expect(reconcileChange('A', '2026-10-31', 130, true)).toEqual({
      reconcile: 'A',
      date: '2026-10-31',
      balance: 130,
      adjust: true,
    });
  });
});
