// The desktop register lists the schedules above the transactions, as desktop and the phone's register do: an account's
// own and those moving money into it, each signed for this account's side; with All accounts every one; none while a
// search or date filter narrows the register, or for a closed account.
import { describe, expect, test } from 'vitest';
import { registerSchedules } from '../../src/desktop/model/scheduled';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true, sortableIndex: 1 },
  { entityType: 'account', entityId: 'OLD', accountName: 'Old', onBudget: true, sortableIndex: 2, hidden: true },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', targetAccountId: 'SAV' },
  { entityType: 'payee', entityId: 'Payee/Transfer:CHK', name: 'Transfer : Checking', targetAccountId: 'CHK' },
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
];

const view = async () => (await offlinePhone(desktopBudget(ENTITIES))).budget.view();
const listed = (rows: ReturnType<typeof registerSchedules>) => rows.map((r) => [r.schedule.id, r.amount]);

describe('scheduled rows in the desktop register', () => {
  test('one account lists its own schedules and the transfers into it, signed for its side', async () => {
    const v = await view();
    expect(listed(registerSchedules(v, 'CHK', { filtering: false }))).toEqual([
      ['S1', -1200],
      ['S2', -100],
    ]);
    expect(listed(registerSchedules(v, 'SAV', { filtering: false }))).toEqual([
      ['S2', 100],
      ['S3', 15],
    ]);
  });

  test('All accounts lists every schedule, as its own account has it', async () => {
    const v = await view();
    expect(listed(registerSchedules(v, 'all', { filtering: false }))).toEqual([
      ['S1', -1200],
      ['S2', -100],
      ['S3', 15],
    ]);
  });

  test('nothing is listed while a search or date filter is on, or for a closed account', async () => {
    const v = await view();
    expect(registerSchedules(v, 'CHK', { filtering: true })).toEqual([]);
    expect(registerSchedules(v, 'all', { filtering: true })).toEqual([]);
    expect(registerSchedules(v, 'OLD', { filtering: false })).toEqual([]);
  });
});
