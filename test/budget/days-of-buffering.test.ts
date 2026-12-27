// Days of Buffering (src/engine/budget/view/days-of-buffering.ts) on made-up entities: Toolkit for YNAB's definition of
// on-budget balances, excluded transfers and starting balances, lookback window, minimum history and rounding.
import { describe, expect, it } from 'vitest';
import {
  DAYS_OF_BUFFERING_LOOKBACK,
  daysOfBuffering,
  type DaysOfBufferingAccount,
} from '../../src/engine/budget/view/days-of-buffering';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';

const tx = (id: string, date: string, amount: number, extra: Partial<Entity> = {}): Entity => ({
  entityId: id,
  entityType: 'transaction',
  accountId: 'CHECKING',
  date,
  amount,
  ...extra,
});

/** Fifteen distinct June days, each with a -20 outflow. */
const fifteenDays = (startDay = 1) =>
  Array.from({ length: 15 }, (_, i) => tx(`T${i}`, `2026-06-${String(startDay + i).padStart(2, '0')}`, -20));

const accounts: DaysOfBufferingAccount[] = [
  { id: 'CHECKING', type: 'Checking', onBudget: true, balance: 3000 },
  { id: 'SAVINGS', type: 'Savings', onBudget: true, balance: 1000 },
  { id: 'CARD', type: 'CreditCard', onBudget: true, balance: -500 },
  { id: 'OFF', type: 'InvestmentAccount', onBudget: false, balance: 5000 },
  { id: 'CLOSED', type: 'Cash', onBudget: true, hidden: true, balance: 999 },
];

describe('Days of Buffering', () => {
  it('divides on-budget working balances by average daily outflow, leaving out transfers, starting balances, rejects and off-budget; a closed account adds its spending, not its balance', () => {
    const entities: Entity[] = [
      { entityId: 'PSTART', entityType: 'payee', name: 'Starting Balance' },
      ...fifteenDays(),
      tx('EXTRA', '2026-06-15', -50),
      tx('OLD', '2026-05-31', -100),
      tx('OFFBUDGET', '2026-06-10', -100, { accountId: 'OFF' }),
      tx('CLOSEDTX', '2026-06-10', -100, { accountId: 'CLOSED' }),
      tx('TRANSFER', '2026-06-10', -500, { targetAccountId: 'SAVINGS', transferTransactionId: 'TRANSFER-OTHER' }),
      tx('STARTING', '2026-06-10', -999, { payeeId: 'PSTART' }),
      tx('REJECTED', '2026-06-10', -50, { accepted: false }),
      tx('DELETED', '2026-06-10', -50, { isTombstone: true }),
      tx('INFLOW', '2026-06-10', 2000),
    ];
    expect(DAYS_OF_BUFFERING_LOOKBACK).toBe(12);
    expect(daysOfBuffering(entities, accounts, { today: '2026-06-30', lookbackMonths: 1 })).toEqual({
      balance: 3500,
      totalOutflow: 450,
      averageDailyOutflow: 450 / 14,
      daysOfBudgeting: 14,
      spendingDays: 15,
      days: 108,
    });
  });

  it('needs 15 distinct days, and rounds one decimal below 10 days and floors from 10 up', () => {
    const fourteen = fifteenDays().slice(0, 14);
    const result = (entities: Entity[], balance: number) =>
      daysOfBuffering(entities, [{ id: 'CHECKING', type: 'Checking', onBudget: true, balance }], {
        today: '2026-06-30',
        lookbackMonths: 1,
      });
    expect(result(fourteen, 120).days).toBeNull();
    expect(result(fourteen, 120).spendingDays).toBe(14);
    // -20 on 15 days: 300 over a 14-day span = 21.428... a day.
    expect(result(fifteenDays(), 120)).toMatchObject({ averageDailyOutflow: 300 / 14, days: 5.6 });
    expect(result(fifteenDays(), 250).days).toBe(11);
  });

  it('looks back by months of 30 days, or all history when asked', () => {
    const old = tx('OLD', '2026-04-01', -100);
    const lookback = (lookbackMonths: number | 'all') =>
      daysOfBuffering([old, ...fifteenDays()], [{ id: 'CHECKING', type: 'Checking', onBudget: true, balance: 1000 }], {
        today: '2026-06-30',
        lookbackMonths,
      });
    // The April outflow is 90 days back: outside one month, inside one year; the span from 1 April to 15 June is 75 days.
    expect(lookback(1)).toMatchObject({ totalOutflow: 300, daysOfBudgeting: 14 });
    expect(lookback(12)).toMatchObject({ totalOutflow: 400, daysOfBudgeting: 75 });
    expect(lookback('all')).toMatchObject({ totalOutflow: 400, daysOfBudgeting: 75 });
  });

  it('can leave credit cards out of the balance without changing which transactions count', () => {
    const entities = [tx('CARDSPEND', '2026-06-15', -10, { accountId: 'CARD' }), ...fifteenDays()];
    const withCards = daysOfBuffering(entities, accounts, { today: '2026-06-30', lookbackMonths: 1 });
    const withoutCards = daysOfBuffering(entities, accounts, {
      today: '2026-06-30',
      lookbackMonths: 1,
      excludeCreditCards: true,
    });
    expect(withCards.balance).toBe(3500);
    expect(withoutCards.balance).toBe(4000);
    expect(withoutCards.totalOutflow).toBe(withCards.totalOutflow);
  });

  it('is attached to the budget view read with today, and left off a read without it', () => {
    const entities = [
      ...accounts
        .filter((a) => !a.hidden)
        .map((a) => ({
          entityId: a.id,
          entityType: 'account',
          accountName: a.id,
          accountType: a.type,
          onBudget: a.onBudget,
          isTombstone: false,
        })),
      tx('OPEN', '2026-05-01', 3500),
      ...fifteenDays(),
    ].map((e) => ({ ...e, entityVersion: 'A-1' }) as Entity);
    const synced = new Map(entities.map((e) => [e.entityId, e]));
    const withDay = readBudget(synced, undefined, {}, '2026-06', 'ynab4', {}, '2026-06-30');
    const withoutDay = readBudget(synced, undefined, {}, '2026-06');
    // Checking holds 3500 - 300 = 3200; 300 spent over a 14-day span = 21.43 a day; 3200 / 21.43 = 149.33 days.
    expect(withDay.daysOfBuffering).toMatchObject({ balance: 3200, totalOutflow: 300, days: 149 });
    // The same read on new YNAB's rules uses the same account balances and transactions, so it gives the same figure.
    expect(readBudget(synced, undefined, {}, '2026-06', 'nynab', {}, '2026-06-30').daysOfBuffering).toEqual(
      withDay.daysOfBuffering,
    );
    expect(withoutDay.daysOfBuffering).toBeUndefined();
  });

  it('leaves out future-dated transactions and balance adjustments', () => {
    const entities: Entity[] = [
      { entityId: 'PADJ', entityType: 'payee', name: 'Reconciliation Balance Adjustment' },
      ...fifteenDays(),
      tx('FUTURE', '2026-07-05', -1000),
      tx('ADJUST', '2026-06-20', -1000, { payeeId: 'PADJ' }),
    ];
    const r = daysOfBuffering(entities, [{ id: 'CHECKING', type: 'Checking', onBudget: true, balance: 280 }], {
      today: '2026-06-30',
      lookbackMonths: 1,
    });
    expect(r.totalOutflow).toBe(300);
    expect(r.spendingDays).toBe(15);
  });

  it('counts a split by its lines that are not transfers, rounded to the currency', () => {
    const split = tx('SPLIT', '2026-06-20', -100, {
      categoryId: 'Category/__Split__',
      subTransactions: [
        { entityId: 'S1', entityType: 'subTransaction', amount: -30.004 },
        {
          entityId: 'S2',
          entityType: 'subTransaction',
          amount: -70,
          targetAccountId: 'SAVINGS',
          transferTransactionId: 'X',
        },
        { entityId: 'S3', entityType: 'subTransaction', amount: -5, isTombstone: true },
      ],
    });
    const r = daysOfBuffering(
      [...fifteenDays(), split],
      [{ id: 'CHECKING', type: 'Checking', onBudget: true, balance: 280 }],
      { today: '2026-06-30', lookbackMonths: 1 },
    );
    expect(r.totalOutflow).toBe(330);
    expect(r.spendingDays).toBe(16);
  });
});
