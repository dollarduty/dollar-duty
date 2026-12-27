// The Payees page: a rename, a combine by another payee's name, and Rename Existing, each as the budget applies it.
import { describe, expect, test } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import { renamedBy, renameOf } from '../../src/engine/edit';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Amazon' },
  { entityType: 'payee', entityId: 'P2', name: 'AMZN Mktp US' },
  { entityType: 'payee', entityId: 'P3', name: 'Corner Shop' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -10,
    payeeId: 'P2',
    categoryId: null,
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: -20,
    payeeId: 'P1',
    categoryId: null,
    cleared: 'Uncleared',
    accepted: true,
  },
];
const phone = () => offlinePhone(desktopBudget(ENTITIES));

describe('the Payees page', () => {
  test('a new name renames; unchanged or unusable sends nothing', async () => {
    const p = await phone();
    const v = p.budget.view();
    const shop = v.payees.find((x) => x.id === 'P3');
    if (!shop) throw new Error('no P3');
    expect(renameOf(shop, ' Corner Shop ', v.payees)).toBeNull();
    expect(renameOf(shop, '', v.payees)).toHaveProperty('problem');
    const r = renameOf(shop, 'Corner Store', v.payees);
    expect(r).toEqual({ change: { renamePayee: 'P3', name: 'Corner Store' }, into: null });
    expect(p.change((r as { change: Change }).change).payees.map((x) => x.name)).toContain('Corner Store');
  });

  test("another payee's name, in any case, combines the two", async () => {
    const p = await phone();
    const v = p.budget.view();
    const amzn = v.payees.find((x) => x.id === 'P2');
    if (!amzn) throw new Error('no P2');
    const r = renameOf(amzn, 'amazon', v.payees) as { change: Change; into: { id: string } };
    expect(r.into.id).toBe('P1');
    const after = p.change(r.change);
    expect(after.payees.map((x) => x.name)).not.toContain('AMZN Mktp US');
    expect(after.accounts[0].transactions.map((t) => t.payee)).toEqual(['Amazon', 'Amazon']);
  });

  test('Rename Existing takes in the used payees a rule matches', async () => {
    const p = await phone();
    let v = p.change({ addPayeeRule: 'P1', operator: 'Starts with', operand: 'AMZN' });
    const amazon = v.payees.find((x) => x.id === 'P1');
    if (!amazon) throw new Error('no P1');
    expect(renamedBy(amazon, v.payees).map((x) => x.name)).toEqual(['AMZN Mktp US']);
    v = p.change({ renameExisting: 'P1' });
    expect(v.accounts[0].transactions.map((t) => t.payee)).toEqual(['Amazon', 'Amazon']);
  });
});
