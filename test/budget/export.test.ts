// Desktop's File → Export (src/engine/budget/reports/export.ts), against what ExporterCSV and ExporterQIF write for the same budget.
import { describe, expect, it } from 'vitest';
import { exportBudget, fileTimestamp } from '../../src/engine/budget/reports/export';
import { emptyLog } from '../../src/engine/budget/changes/log';
import type { Entity } from '../../src/engine/sync';

const tx = (e: Partial<Entity> & { entityId: string }): Entity =>
  ({ entityType: 'transaction', accountId: 'ACC', cleared: 'Uncleared', accepted: true, ...e }) as Entity;

const budget = (locale = 'en_US'): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: locale, dateLocale: locale },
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
        entityId: 'CARD',
        accountName: 'Visa: Gold',
        accountType: 'CreditCard',
        onBudget: true,
        sortableIndex: 2,
      },
      { entityType: 'masterCategory', entityId: 'EVERYDAY', name: 'Everyday', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Groceries',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'GAS',
        name: 'Fuel',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 2,
      },
      { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
      { entityType: 'monthlyCategoryBudget', entityId: 'MCB/2026-10/FOOD', categoryId: 'FOOD', budgeted: 100 },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop "Rite"', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:CARD', name: 'Transfer : Visa: Gold', enabled: true },
      tx({
        entityId: 'T1',
        date: '2026-10-02',
        amount: -40.5,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        memo: 'milk',
        cleared: 'Cleared',
        flag: 'Red',
        checkNumber: '12',
      }),
      tx({
        entityId: 'T4',
        date: '2026-10-01',
        amount: 2000,
        payeeId: 'BOSS',
        categoryId: 'Category/__ImmediateIncome__',
      }),
      tx({
        entityId: 'T3',
        date: '2026-10-09',
        amount: -100,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        memo: 'trip',
        cleared: 'Reconciled',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'T3_0', amount: -70, categoryId: 'FOOD', memo: 'week' },
          { entityType: 'subTransaction', entityId: 'T3_1', amount: -30, categoryId: 'GAS', memo: '' },
        ],
      }),
      tx({
        entityId: 'T6',
        date: '2026-10-10',
        amount: -50,
        payeeId: 'Payee/Transfer:CARD',
        targetAccountId: 'CARD',
        transferTransactionId: 'T6_T_0',
      }),
      tx({
        entityId: 'T6_T_0',
        accountId: 'CARD',
        date: '2026-10-10',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        targetAccountId: 'ACC',
        transferTransactionId: 'T6',
      }),
    ].map((e) => [e.entityId, e as Entity]),
  );

const AT = new Date(2026, 9, 26, 14, 3);
const run = (
  kind: 'csv' | 'qif' | 'budget-csv',
  synced = budget(),
  view?: { register: string; name: string; query: string; months?: { from: string; to: string } },
) => exportBudget(synced, emptyLog(), 'Home', kind, AT, view);

describe('file names', () => {
  it('stamps them as formatFileTimestamp does, "YYYY-MM-DD LNN A"', () => {
    expect(fileTimestamp(AT)).toBe('2026-10-26 203 PM');
    expect(fileTimestamp(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05 1230 AM');
    expect(run('csv').map((f) => f.name)).toEqual([
      'Home as of 2026-10-26 203 PM-Register.csv',
      'Home as of 2026-10-26 203 PM-Budget.csv',
    ]);
    expect(run('budget-csv').map((f) => f.name)).toEqual(['Home as of 2026-10-26 203 PM-Budget.csv']);
    // One QIF per account, the name cleaned of characters a file can't hold.
    expect(run('qif').map((f) => f.name)).toEqual([
      'Home-Bank as of 2026-10-26 203 PM.qif',
      'Home-Visa- Gold as of 2026-10-26 203 PM.qif',
    ]);
  });
});

describe('register CSV', () => {
  it('writes every account oldest first, a split line by line, with the running balance', () => {
    const [register] = run('csv');
    expect(register.text.split('\n')).toEqual([
      '﻿"Account","Flag","Check Number","Date","Payee","Category","Master Category","Sub Category","Memo","Outflow","Inflow","Cleared","Running Balance"',
      '"Bank",,,10/01/2026,"Employer","Income:Available this month","Income","Available this month",,$0.00,$2000.00,U,$2000.00',
      '"Bank",Red,12,10/02/2026,"Shop ""Rite""","Everyday:Groceries","Everyday","Groceries","milk",$40.50,$0.00,C,$1959.50',
      '"Bank",,,10/09/2026,"Shop ""Rite""","Everyday:Groceries","Everyday","Groceries","(Split 1/2) week / trip",$70.00,$0.00,R,$1859.50',
      '"Bank",,,10/09/2026,"Shop ""Rite""","Everyday:Fuel","Everyday","Fuel","(Split 2/2) trip",$30.00,$0.00,R,$1859.50',
      '"Bank",,,10/10/2026,"Transfer : Visa: Gold",,,,,$50.00,$0.00,U,$1809.50',
      '"Visa: Gold",,,10/10/2026,"Transfer : Bank",,,,,$0.00,$50.00,U,$50.00',
      '',
    ]);
  });

  it('writes a decimal comma, the symbol on its side and tab-separated columns where the locale does', () => {
    const [register] = run('csv', budget('de_DE'));
    expect(register.text.split('\n')[2]).toBe(
      '"Bank"\tRed\t12\t02.10.2026\t"Shop ""Rite"""\t"Everyday:Groceries"\t"Everyday"\t"Groceries"\t"milk"\t40,50€\t0,00€\tC\t1959,50€',
    );
  });

  it('keeps to the register view, its running balances unchanged', () => {
    const [register] = run('csv', budget(), { register: 'ACC', name: 'Bank', query: 'payee: Employer' });
    expect(register.text.split('\n').slice(1, -1)).toEqual([
      '"Bank",,,10/01/2026,"Employer","Income:Available this month","Income","Available this month",,$0.00,$2000.00,U,$2000.00',
    ]);
  });

  it('keeps to the register view’s Dates, with or without a search', () => {
    const lines = (months: { from: string; to: string }, query = '') =>
      run('csv', budget(), { register: 'ACC', name: 'Bank', query, months })[0].text.split('\n').slice(1, -1);
    expect(lines({ from: '2026-09', to: '2026-09' })).toEqual([]);
    expect(lines({ from: '2026-10', to: '2026-10' }, 'payee: Employer')).toHaveLength(1);
    expect(lines({ from: '2026-10', to: '2026-10' }).length).toBeGreaterThan(1);
  });
});

describe('budget CSV', () => {
  it('writes each category for each month with data, a blank line after each month', () => {
    const [b] = run('budget-csv');
    expect(b.text.split('\n')).toEqual([
      '﻿"Month","Category","Master Category","Sub Category","Budgeted","Outflows","Category Balance"',
      '"October 2026","Everyday:Groceries","Everyday","Groceries",$100.00,$110.50,-$10.50',
      '"October 2026","Everyday:Fuel","Everyday","Fuel",$0.00,$30.00,-$30.00',
      '',
      '',
    ]);
  });
});

describe('QIF', () => {
  it('writes each account as desktop does, a split with its lines', () => {
    const [bank, card] = run('qif');
    expect(bank.text.split('\n')).toEqual([
      '!Type:Bank',
      ...['D10/01/2026', 'T2000.00', 'PEmployer', 'M', 'N', 'LIncome:Available this month', '^'],
      ...['D10/02/2026', 'T-40.50', 'PShop "Rite"', 'Mmilk', 'N12', 'Cc', 'LEveryday:Groceries', '^'],
      ...[
        'D10/09/2026',
        'T-100.00',
        'PShop "Rite"',
        'Mtrip',
        'N',
        'CR',
        'LSplit Transaction',
        'SEveryday:Groceries',
        'Eweek',
        '$-70.00',
        'SEveryday:Fuel',
        'E',
        '$-30.00',
        '^',
      ],
      ...['D10/10/2026', 'T-50.00', 'PTransfer : Visa: Gold', 'M', 'N', '^'],
      '',
    ]);
    expect(card.text).toBe('!Type:Bank\nD10/10/2026\nT50.00\nPTransfer : Bank\nM\nN\n^\n');
  });

  it('writes the day first unless the budget writes the month first, and always a decimal point', () => {
    const [bank] = run('qif', budget('de_DE'));
    expect(bank.text.split('\n').slice(8, 10)).toEqual(['D02/10/2026', 'T-40.50']);
  });
});
