import { describe, expect, test } from 'vitest';
import type { Scheduled } from '../../src/engine/budget/model';
import { scheduledInOrder } from '../../src/desktop/accounts/ScheduledRows';
import { NEWEST_FIRST, type RegisterSort } from '../../src/desktop/model/register-sort';
import { registerSchedules } from '../../src/desktop/model/scheduled';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true, sortableIndex: 1 },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  { entityType: 'payee', entityId: 'P2', name: 'Gym' },
  { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', targetAccountId: 'SAV' },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S1',
    accountId: 'CHK',
    date: '2026-12-01',
    frequency: 'Monthly',
    amount: -1200,
    payeeId: 'P1',
    categoryId: 'C1',
    memo: 'rent',
  },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S2',
    accountId: 'CHK',
    date: '2026-12-05',
    frequency: 'Weekly',
    amount: -100,
    payeeId: 'Payee/Transfer:SAV',
    categoryId: null,
    targetAccountId: 'SAV',
  },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S3',
    accountId: 'SAV',
    date: '2026-12-09',
    frequency: 'Yearly',
    amount: 15,
    payeeId: 'P1',
    categoryId: null,
  },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S4',
    accountId: 'CHK',
    date: '2026-12-05',
    frequency: 'Monthly',
    amount: -40,
    payeeId: 'P2',
    categoryId: null,
  },
];

const view = async () => (await offlinePhone(desktopBudget(ENTITIES))).budget.view();
const ids = (rows: { schedule: Scheduled }[]) => rows.map((r) => r.schedule.id).join(' ');
const ASC: RegisterSort = { key: 'date', dir: 'asc' };
const BY_PAYEE: RegisterSort = { key: 'payee', dir: 'asc' };
const BY_OUTFLOW: RegisterSort = { key: 'outflow', dir: 'desc' };

/** A made-up schedule row, only the parts the order reads. */
const item = (id: string, date: string) => ({ schedule: { id, date } as unknown as Scheduled, amount: 0, payee: id });

describe('the Scheduled Transactions block follows the register’s date sort', () => {
  const items = [item('a', '2026-12-01'), item('b', '2026-12-05'), item('c', '2026-12-05'), item('d', '2026-12-09')];

  test('by default, the latest scheduled date is first', () => {
    expect(ids(scheduledInOrder(items, NEWEST_FIRST))).toBe('d b c a');
  });

  test('date ascending puts the earliest first', () => {
    expect(ids(scheduledInOrder(items, ASC))).toBe('a b c d');
  });

  test('a register sorted by another column keeps the block newest first', () => {
    expect(ids(scheduledInOrder(items, BY_PAYEE))).toBe('d b c a');
    expect(ids(scheduledInOrder(items, BY_OUTFLOW))).toBe('d b c a');
  });

  test('a day’s schedules keep the order they came in, whichever way the dates run', () => {
    const sameDay = [item('c', '2026-12-05'), item('b', '2026-12-05')];
    expect(ids(scheduledInOrder(sameDay, NEWEST_FIRST))).toBe('c b');
    expect(ids(scheduledInOrder(sameDay, ASC))).toBe('c b');
  });

  test('the list handed in is not changed, and a new list comes back', () => {
    const before = ids(items);
    const newest = scheduledInOrder(items, NEWEST_FIRST);
    const oldest = scheduledInOrder(items, ASC);
    expect(newest).not.toBe(items);
    expect(oldest).not.toBe(items);
    expect(ids(items)).toBe(before);
  });

  test('a schedule already due sorts by its own date, as its “Due” label is only the words written', () => {
    const due = [item('x', '2026-11-30'), item('y', '2026-12-30')];
    expect(ids(scheduledInOrder(due, NEWEST_FIRST))).toBe('y x');
    expect(ids(scheduledInOrder(due, ASC))).toBe('x y');
  });
});

describe('the register’s own schedules in that order', () => {
  test('one account, newest first by default and earliest first when the date head sorts ascending', async () => {
    const v = await view();
    const checking = registerSchedules(v, 'CHK', { filtering: false });
    expect(ids(scheduledInOrder(checking, NEWEST_FIRST))).toBe('S4 S2 S1');
    expect(ids(scheduledInOrder(checking, ASC))).toBe('S1 S4 S2');
  });

  test('a transfer in, shown on the account it comes to, follows the same order', async () => {
    const v = await view();
    const savings = registerSchedules(v, 'SAV', { filtering: false });
    expect(ids(scheduledInOrder(savings, NEWEST_FIRST))).toBe('S3 S2');
    expect(ids(scheduledInOrder(savings, ASC))).toBe('S2 S3');
  });
});
