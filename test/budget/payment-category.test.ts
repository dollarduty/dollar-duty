// A card's payment category on new YNAB's rules is its Pre-YNAB Debt category, made as desktop makes one
// (MasterCategoryList.findPreYnabDebtCategory) the first time money is assigned to it, never before.
import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/budget/changes/fields';
import { context } from '../../src/engine/budget/changes/records';
import { categoryBudgetId, PRE_YNAB_DEBT_MASTER, preYnabDebtCategoryId } from '../../src/engine/core/schema';
import { type Entity, Replica } from '../../src/engine/sync';

const CARD = 'A-card';
const card = (): Replica => {
  const start: Entity[] = [
    {
      entityId: 'A1',
      entityType: 'budgetMetaData',
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
      isTombstone: false,
      entityVersion: 'A-1',
    },
    {
      entityId: 'MB/2026-10',
      entityType: 'monthlyBudget',
      month: '2026-10-01',
      isTombstone: false,
      entityVersion: 'A-2',
    },
    {
      entityId: CARD,
      entityType: 'account',
      accountName: 'Visa: Gold',
      accountType: 'CreditCard',
      onBudget: true,
      sortableIndex: 0,
      isTombstone: false,
      entityVersion: 'A-3',
    },
  ] as Entity[];
  return new Replica({ device: 'phone' }, new Map(start.map((e) => [e.entityId, e])));
};

describe('a card’s payment category', () => {
  it('is made, as desktop makes a Pre-YNAB Debt category, when money is first assigned to it', () => {
    const replica = card();
    const c = context(replica, 'seed');
    const pay = preYnabDebtCategoryId(CARD);
    expect(replica.entities.get(pay)).toBeUndefined();
    expect(FIELDS.budgeted.write(c, categoryBudgetId('2026-11', pay), 120)).toBeUndefined();
    expect(replica.entities.get(PRE_YNAB_DEBT_MASTER)).toMatchObject({
      entityType: 'masterCategory',
      name: 'Pre-YNAB Debt',
      type: 'OUTFLOW',
    });
    expect(replica.entities.get(pay)).toMatchObject({
      entityType: 'category',
      name: 'Visa- Gold',
      masterCategoryId: PRE_YNAB_DEBT_MASTER,
      isTombstone: false,
    });
    // Desktop confines the new category's overspending in the budget's first month.
    expect(replica.entities.get(categoryBudgetId('2026-10', pay))).toMatchObject({ overspendingHandling: 'Confined' });
    expect(FIELDS.budgeted.read(c, categoryBudgetId('2026-11', pay))).toBe(120);
  });

  it('isn’t made for an account that is gone', () => {
    const replica = card();
    const c = context(replica, 'seed');
    expect(FIELDS.budgeted.write(c, categoryBudgetId('2026-11', preYnabDebtCategoryId('A-none')), 5)).toBe(
      'The account is gone',
    );
    expect(replica.entities.get(preYnabDebtCategoryId('A-none'))).toBeUndefined();
  });
});
