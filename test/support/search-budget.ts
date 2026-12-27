// A small budget for the register search's tests: three accounts (one off budget), a master category with three
// categories, payees with transfers among them, and transactions covering splits, income, transfers and the scheduler.
import type { Entity } from '../../src/engine/sync';

const HIDDEN = 'MasterCategory/__Hidden__';
const tx = (e: Partial<Entity> & { entityId: string }): Entity => ({ entityType: 'transaction', accountId: 'ACC', cleared: 'Uncleared', accepted: true, ...e }) as Entity;

export const budget = (locale = 'en_US'): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: locale, dateLocale: locale },
      { entityType: 'account', entityId: 'ACC', accountName: 'Bank', accountType: 'Checking', onBudget: true, sortableIndex: 1 },
      { entityType: 'account', entityId: 'CARD', accountName: 'Visa', accountType: 'CreditCard', onBudget: true, sortableIndex: 2 },
      { entityType: 'account', entityId: 'LOAN', accountName: 'Car Loan', accountType: 'Liability', onBudget: false, sortableIndex: 3 },
      { entityType: 'masterCategory', entityId: HIDDEN, name: 'Hidden Categories', type: 'OUTFLOW', sortableIndex: -1073741824 },
      { entityType: 'masterCategory', entityId: 'EVERYDAY', name: 'Everyday', type: 'OUTFLOW', sortableIndex: 1 },
      { entityType: 'category', entityId: 'FOOD', name: 'Groceries', type: 'OUTFLOW', masterCategoryId: 'EVERYDAY', sortableIndex: 1 },
      { entityType: 'category', entityId: 'FOODOUT', name: 'Groceries Out', type: 'OUTFLOW', masterCategoryId: 'EVERYDAY', sortableIndex: 2 },
      { entityType: 'category', entityId: 'GAS', name: 'Fuel', type: 'OUTFLOW', masterCategoryId: 'EVERYDAY', sortableIndex: 3 },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'SHOPRITE', name: 'Shoprite', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:CARD', name: 'Transfer : Visa', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:LOAN', name: 'Transfer : Car Loan', enabled: true },
      tx({ entityId: 'T1', date: '2026-10-02', amount: -40, payeeId: 'SHOP', categoryId: 'FOOD', memo: 'milk', cleared: 'Cleared', flag: 'Red' }),
      tx({ entityId: 'T2', date: '2026-10-05', amount: -12.5, payeeId: 'SHOPRITE', categoryId: 'FOODOUT', checkNumber: '1042' }),
      tx({
        entityId: 'T3',
        date: '2026-10-09',
        amount: -100,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        cleared: 'Reconciled',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'T3_0', amount: -70, categoryId: 'FOOD', memo: 'week' },
          { entityType: 'subTransaction', entityId: 'T3_1', amount: -30, categoryId: 'GAS', memo: '' },
        ],
      }),
      tx({ entityId: 'T4', date: '2026-10-01', amount: 2000, payeeId: 'BOSS', categoryId: 'Category/__DeferredIncome__' }),
      tx({ entityId: 'T5', date: '2026-09-30', amount: 500, payeeId: 'BOSS', categoryId: 'Category/__ImmediateIncome__' }),
      // A transfer between budget accounts, both sides uncategorized; and one to an off-budget loan, uncategorized.
      tx({ entityId: 'T6', date: '2026-10-10', amount: -50, payeeId: 'Payee/Transfer:CARD', targetAccountId: 'CARD', transferTransactionId: 'T6_T_0' }),
      tx({ entityId: 'T6_T_0', accountId: 'CARD', date: '2026-10-10', amount: 50, payeeId: 'Payee/Transfer:ACC', targetAccountId: 'ACC', transferTransactionId: 'T6' }),
      tx({ entityId: 'T7', date: '2026-10-11', amount: -80, payeeId: 'Payee/Transfer:LOAN', targetAccountId: 'LOAN', transferTransactionId: 'T7_T_0' }),
      tx({ entityId: 'T7_T_0', accountId: 'LOAN', date: '2026-10-11', amount: 80, payeeId: 'Payee/Transfer:ACC', targetAccountId: 'ACC', transferTransactionId: 'T7' }),
      // Entered by the scheduler, not yet approved; and one with no category.
      tx({ entityId: 'T8', date: '2026-10-15', amount: -9, payeeId: 'SHOP', categoryId: 'GAS', accepted: false, dateEnteredFromSchedule: '2026-10-15' }),
      tx({ entityId: 'T9', date: '2026-10-16', amount: -3, payeeId: 'SHOP' }),
    ].map((e) => [e.entityId, e as Entity]),
  );
