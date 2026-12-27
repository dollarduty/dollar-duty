// What the import of an Actual export says of it (src/engine/import/actual-convert.ts), in the order the screens list it,
// and the payees it makes for accounts. A made-up budget with one of nearly everything that isn't kept as it was.
import { describe, expect, it } from 'vitest';
import { type ActualBudget, type ActualSchedule, type ActualTransaction, actualToNynab } from '../../src/engine/import';

const TODAY = '2026-12-22';
const account = (id: string, offBudget = false) => ({
  id,
  name: ` ${id} `,
  offBudget,
  closed: false,
  sortOrder: null,
  lastReconciled: null,
});
const transaction = (id: string, accountId: string, amount: number, more: Partial<ActualTransaction> = {}) => ({
  id,
  accountId,
  amount,
  date: '2026-12-03',
  payeeId: null,
  categoryId: null,
  memo: '',
  cleared: true,
  reconciled: false,
  startingBalance: false,
  transferId: null,
  transferAccountId: null,
  importedId: null,
  importedPayee: null,
  scheduleId: null,
  isSplit: false,
  splits: [],
  ...more,
});
const line = (id: string, amount: number, payeeId: string) => ({
  id,
  amount,
  payeeId,
  categoryId: 'food',
  memo: '',
  cleared: true,
  reconciled: false,
  transferId: null,
  transferAccountId: null,
});
const schedule = (id: string, more: Partial<ActualSchedule>): ActualSchedule => ({
  id,
  name: id,
  nextDate: '2027-01-05',
  accountId: 'Bank',
  payeeId: null,
  transferAccountId: null,
  amount: -900,
  amountKind: 'is',
  date: '2027-01-05',
  dateExact: true,
  posts: true,
  categoryId: 'pay',
  memo: '',
  hasSplits: false,
  ...more,
});

const src: ActualBudget = {
  name: 'Made up',
  preferences: {
    budgetType: 'envelope',
    currencyCode: null,
    numberFormat: null,
    dateFormat: null,
    hideFraction: false,
  },
  accounts: [account('Bank'), account('Pocket'), account('Jar')],
  categoryGroups: [
    { id: 'g', name: 'Daily', isIncome: false, hidden: false, sortOrder: 1 },
    { id: 'i', name: 'Income', isIncome: true, hidden: false, sortOrder: 1 },
  ],
  categories: [
    { id: 'food', groupId: 'g', name: 'Food', isIncome: false, hidden: false, sortOrder: 1 },
    { id: 'pay', groupId: 'i', name: 'Pay', isIncome: true, hidden: false, sortOrder: 1 },
  ],
  payees: [
    { id: 'shop', name: 'Shop' },
    { id: 'cafe', name: 'Cafe' },
  ],
  transactions: [
    transaction('wage', 'Bank', 90000, { categoryId: 'pay', importedId: 'bank-1' }),
    transaction('out', 'Bank', -500, { transferId: 'in', transferAccountId: 'Pocket' }),
    transaction('in', 'Pocket', 500, { transferId: 'out', transferAccountId: 'Bank', date: '2026-12-04' }),
    transaction('lone', 'Bank', -700, { transferAccountId: 'Pocket' }),
    transaction('split', 'Bank', -1000, { isSplit: true, splits: [line('a', -300, 'shop'), line('b', -400, 'cafe')] }),
  ],
  budgeted: [{ month: '2020-01', categoryId: 'food', amount: 100, carryover: false }],
  buffered: [{ month: '2026-12', buffered: 4000 }],
  firstMonth: '2026-12',
  notes: { pay: 'Monthly', 'budget-2019-05': 'Long ago' },
  schedules: [
    schedule('jar', { transferAccountId: 'Jar', date: '2027-01-05', amountKind: 'isapprox' }),
    schedule('lost', { accountId: null }),
    schedule('self', { transferAccountId: 'Bank' }),
  ],
  unread: { rules: 2, templates: 1, payeeLocations: 1 },
};

describe('the report of an Actual import', () => {
  const made = actualToNynab(src, TODAY);

  it('lists what changed in one order, counting no schedule among the transactions', () => {
    expect(made.from?.changed.map((s) => s.replace(/^(.{0,60}).*/s, '$1'))).toEqual([
      expect.stringMatching(/^Income categories are one/),
      expect.stringMatching(/^YNAB4’s split lines have no payee/),
      expect.stringMatching(/^1 transfer side YNAB4 can’t link/),
      expect.stringMatching(/^1 transfer had a different date/),
      expect.stringMatching(/^1 split whose lines/),
      expect.stringMatching(/^Money you held for later in 1 month/),
      expect.stringMatching(/^Schedules that aren’t exactly/),
    ]);
    // Two schedules name the income category too, and aren't in the count.
    expect(made.from?.changed[0]).toMatch(/on 1 transaction or split line\.$/);
    expect(made.scheduled_transactions.map((s) => s.memo)).toEqual(['Pay', 'Pay']);
  });

  it('lists what is left out in one order', () => {
    expect(made.from?.dropped).toEqual([
      expect.stringMatching(/^Amounts budgeted in 1 category-month before 2026-09/),
      'The bank’s own ids on 1 imported transaction.',
      'Notes of 1 income category or group.',
      'Notes of 1 month with nothing else in it.',
      '1 schedule: “lost” names no account.',
      '2 rules (for payees, categories and the like).',
      expect.stringMatching(/^Budget templates and goals of 1 category\./),
      '1 payee location.',
    ]);
  });

  it('makes a payee of an account once, for each that a plain transaction or schedule needs, after Actual’s own', () => {
    expect(made.payees.map((p) => p.name)).toEqual(['Shop', 'Cafe', 'Pocket', 'Bank']);
    expect(made.scheduled_transactions.map((s) => s.payee_id)).toEqual([null, 'actual/account/Bank']);
    expect(made.transactions.find((t) => t.amount === -7000)?.payee_id).toBe('actual/account/Pocket');
  });
});
