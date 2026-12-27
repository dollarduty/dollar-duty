// How a register is shown: desktop's Running Balance column, reconciled transactions hidden, and the
// columns each register chooses (src/desktop/accounts/columns.ts). Reads only: nothing here changes the budget.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { olderRows, readBudget, runningBalances } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';
import { columnsOf, DEFAULT, drawn, everyRegister } from '../../src/desktop/accounts/columns';

const tx = (
  id: string,
  accountId: string,
  date: string,
  amount: number,
  cleared = 'Uncleared',
  more: Partial<Entity> = {},
): Entity =>
  ({
    entityType: 'transaction',
    entityId: id,
    accountId,
    date,
    amount,
    payeeId: 'SHOP',
    categoryId: 'FOOD',
    cleared,
    accepted: true,
    ...more,
  }) as Entity;

const budget = (transactions: Entity[]): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      {
        entityType: 'account',
        entityId: 'CASH',
        accountName: 'Cash',
        accountType: 'Cash',
        onBudget: true,
        sortableIndex: 2,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'ANN', name: 'Ann', enabled: true },
      ...transactions,
    ].map((e) => [e.entityId, e as Entity]),
  );

describe('the Running Balance column', () => {
  it('is the account’s balance once each transaction is added, oldest first, the larger amount first within a day', () => {
    const synced = budget([
      tx('A', 'ACC', '2026-10-01', 100, 'Reconciled'),
      tx('B', 'ACC', '2026-10-03', -30),
      tx('C', 'ACC', '2026-10-03', 50),
      tx('D', 'ACC', '2026-10-02', -20.1, 'Cleared'),
      tx('X', 'CASH', '2026-10-02', 7),
    ]);
    expect(runningBalances(synced, emptyLog(), 'ACC')).toEqual({ A: 100, D: 79.9, C: 129.9, B: 99.9 });
  });

  it('ends at the account’s balance to the cent, however many amounts with cents it adds', () => {
    const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    const many = Array.from({ length: 300 }, (_, i) => tx(`T${i}`, 'ACC', day(i), i % 3 ? 0.1 : -0.07));
    const synced = budget(many);
    const balances = runningBalances(synced, emptyLog(), 'ACC');
    const account = readBudget(synced, emptyLog(), {}, '2026-10').accounts.find((a) => a.id === 'ACC');
    expect(Object.keys(balances)).toHaveLength(300);
    // 200 × 0.10 − 100 × 0.07, with no float error left over, as each balance before it.
    expect(balances.T299).toBe(13);
    expect(account?.balance).toBe(13);
    for (const n of Object.values(balances)) expect(Math.round(n * 100) / 100).toBe(n);
  });

  it('orders a day’s alike amounts by check number, then payee, so each keeps one balance', () => {
    const synced = budget([
      tx('P', 'ACC', '2026-10-01', -5, 'Uncleared', { checkNumber: '10' }),
      tx('Q', 'ACC', '2026-10-01', -5, 'Uncleared', { checkNumber: '9' }),
      tx('R', 'ACC', '2026-10-01', -5, 'Uncleared', { payeeId: 'ANN' }),
    ]);
    // No check number sorts first; then 9 before 10, in natural order.
    expect(runningBalances(synced, emptyLog(), 'ACC')).toEqual({ R: -5, Q: -10, P: -15 });
  });

  it('is none for All accounts, which desktop draws without it', () => {
    expect(runningBalances(budget([tx('A', 'ACC', '2026-10-01', 1)]), emptyLog(), 'all')).toEqual({});
  });
});

describe('reconciled transactions hidden', () => {
  // 150 reconciled, then 5 not: the newest page of the register is all reconciled but for those.
  const old = Array.from({ length: 150 }, (_, i) =>
    tx(`R${i}`, 'ACC', `2025-${String(1 + (i % 12)).padStart(2, '0')}-10`, -1, 'Reconciled'),
  );
  const fresh = Array.from({ length: 5 }, (_, i) =>
    tx(`U${i}`, 'ACC', `2026-10-0${i + 1}`, -2, i % 2 ? 'Cleared' : 'Uncleared'),
  );
  const older = tx('OLDU', 'ACC', '2024-01-01', -3);
  const synced = budget([...old, ...fresh, older]);

  it('leaves the rest of the register, in its order, from its start', () => {
    const page = olderRows(synced, emptyLog(), 'ACC', null, 100, true);
    expect(page.rows.map((t) => t.id)).toEqual(['U4', 'U3', 'U2', 'U1', 'U0', 'OLDU']);
    expect(page.more).toBe(false);
    expect(olderRows(synced, emptyLog(), 'all', null, 100, true).rows.map((t) => t.id)).toEqual([
      'U4',
      'U3',
      'U2',
      'U1',
      'U0',
      'OLDU',
    ]);
  });

  it('pages on from the last row shown, without a row twice or missed', () => {
    const first = olderRows(synced, emptyLog(), 'ACC', null, 2, true);
    expect([first.rows.map((t) => t.id), first.more]).toEqual([['U4', 'U3'], true]);
    const next = olderRows(synced, emptyLog(), 'ACC', 'U3', 10, true);
    expect([next.rows.map((t) => t.id), next.more]).toEqual([['U2', 'U1', 'U0', 'OLDU'], false]);
  });

  it('leaves the register as it was when reconciled transactions show', () => {
    expect(olderRows(synced, emptyLog(), 'ACC', null, 1000).rows).toHaveLength(156 - 60);
  });
});

describe('the columns a register chooses', () => {
  it('are desktop’s until chosen: Flag, Cleared and Memo on, Check and Running Balance off, reconciled shown', () => {
    expect(columnsOf({}, 'ACC')).toEqual({
      flag: true,
      cleared: true,
      check: false,
      memo: true,
      balance: false,
      reconciled: true,
    });
  });

  it('are each register’s own', () => {
    const saved = { ACC: { check: true, reconciled: false } };
    expect(columnsOf(saved, 'ACC')).toMatchObject({ check: true, reconciled: false });
    expect(columnsOf(saved, 'CASH')).toEqual(DEFAULT);
  });

  it('given to every register, each keeps whether it shows reconciled, and All accounts its own Running Balance', () => {
    const saved = {
      ACC: { check: true, balance: true, reconciled: false },
      CASH: { memo: false, reconciled: false },
      all: { balance: false, flag: false },
    };
    const out = everyRegister(saved, columnsOf(saved, 'ACC'));
    expect(columnsOf(out, 'CASH')).toEqual({ ...DEFAULT, check: true, balance: true, reconciled: false });
    expect(columnsOf(out, 'NEW')).toEqual({ ...DEFAULT, check: true, balance: true });
    expect(columnsOf(out, 'ACC')).toEqual({ ...DEFAULT, check: true, balance: true, reconciled: false });
    expect(columnsOf(out, 'all')).toEqual({ ...DEFAULT, check: true, balance: false });
  });

  it('are drawn without Memo in a narrow window, and without Running Balance in All accounts', () => {
    const chosen = { ...DEFAULT, balance: true };
    expect(drawn(chosen, false, true)).toMatchObject({ memo: false, balance: true });
    expect(drawn(chosen, true, false)).toMatchObject({ memo: true, balance: false });
  });
});
