// Managing payees (src/engine/budget/changes/payees.ts) as desktop's Payee Settings does: a rename remembers the old name as
// an import rule, a rename to another payee's name combines the two for good, hiding switches one out of the list,
// rules are edited with their operators, Rename Existing combines the payees they match, and a payee's category is set.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const synced = new Map<string, Entity>(
  [
    { entityType: 'payee', entityId: 'SHOP', name: 'Corner Shop', enabled: true },
    { entityType: 'payee', entityId: 'MART', name: 'Mart', enabled: true },
    { entityType: 'payee', entityId: 'CAFE', name: 'Cafe', enabled: true },
    { entityType: 'payee', entityId: 'Payee/Transfer:ACC', name: 'Transfer : Bank', enabled: true },
    {
      entityType: 'payeeStringCondition',
      entityId: 'R1',
      operator: 'Is',
      operand: 'corner shop',
      parentPayeeId: 'CAFE',
    },
    {
      entityType: 'payeeStringCondition',
      entityId: 'R2',
      operator: 'Contains',
      operand: 'shop',
      parentPayeeId: 'SHOP',
    },
    { entityType: 'transaction', entityId: 'T1', accountId: 'ACC', payeeId: 'SHOP', amount: -5, date: '2026-01-02' },
    {
      entityType: 'scheduledTransaction',
      entityId: 'S1',
      accountId: 'ACC',
      payeeId: 'SHOP',
      amount: -5,
      date: '2026-02-02',
    },
    { entityType: 'transaction', entityId: 'T2', accountId: 'ACC', payeeId: 'MART', amount: -7, date: '2026-01-03' },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}
const stateOf = (out: ReturnType<typeof record>, from = synced) => fold(from, out.log).entities;

describe('payees', () => {
  it('renames a payee, moving another payee’s “Is” rule for the old name, and undoes it', () => {
    const out = record(emptyLog(), { renamePayee: 'SHOP', name: ' Corner Store ' }, synced, ids());
    expect(out.done).toBe('payee-saved');
    const e = stateOf(out);
    expect(e.get('SHOP')?.name).toBe('Corner Store');
    expect(e.get('R1')?.isTombstone).toBe(true);
    // Its own "Contains shop" rule already matches the old name, so no rule is added.
    expect(
      [...e.values()].filter((x) => x.entityType === 'payeeStringCondition' && !x.isTombstone).map((x) => x.entityId),
    ).toEqual(['R2']);
    const undone = toggle(out.log, out.entry, synced, ids())!;
    const u = fold(synced, undone.log).entities;
    expect(u.get('SHOP')?.name).toBe('Corner Shop');
    expect(u.get('R1')?.isTombstone).toBeFalsy();
    expect(u.get('R1')?.parentPayeeId).toBe('CAFE');
  });

  it('remembers the old name as an “Is” rule when no rule matches it', () => {
    const out = record(emptyLog(), { renamePayee: 'MART', name: 'SuperMart' }, synced, ids());
    expect(stateOf(out).get('ID1')).toMatchObject({
      entityType: 'payeeStringCondition',
      operator: 'Is',
      operand: 'Mart',
      parentPayeeId: 'MART',
      isTombstone: false,
    });
    // A change of case is no rename to remember.
    const cased = record(emptyLog(), { renamePayee: 'MART', name: 'MART' }, synced, ids());
    expect(cased.done).toBe('payee-saved');
    expect(stateOf(cased).has('ID1')).toBe(false);
  });

  it('combines a payee into the one whose name it is given, for good', () => {
    const out = record(emptyLog(), { renamePayee: 'SHOP', name: 'mart' }, synced, ids());
    expect(out.done).toBe('payee-combined');
    const e = stateOf(out);
    expect(e.get('SHOP')?.isTombstone).toBe(true);
    expect(['T1', 'S1', 'T2'].map((id) => e.get(id)?.payeeId)).toEqual(['MART', 'MART', 'MART']);
    expect(e.get('R2')?.parentPayeeId).toBe('MART');
    expect(e.get('MART')?.name).toBe('Mart');
    expect(toggle({ ...out.log, steps: [] }, out.entry, new Map(e), ids())?.refused).toBe(true);
  });

  it('leaves to desktop what it can’t do whole, and refuses transfer names', () => {
    const split = new Map(synced);
    split.set('T3', {
      entityType: 'transaction',
      entityId: 'T3',
      payeeId: 'MART',
      subTransactions: [{ entityId: 'T3/1', payeeId: 'SHOP' }],
    } as Entity);
    expect(record(emptyLog(), { renamePayee: 'SHOP', name: 'Mart' }, split, ids()).done).toBe('payee-on-desktop');
    expect(record(emptyLog(), { renamePayee: 'SHOP', name: 'transfer: Bank' }, synced, ids()).done).toBe(
      'payee-name-invalid',
    );
    expect(record(emptyLog(), { renamePayee: 'Payee/Transfer:ACC', name: 'Bank' }, synced, ids()).entry).toBe('');
  });

  it('hides a payee and shows it again', () => {
    const hid = record(emptyLog(), { hidePayee: 'CAFE', hidden: true }, synced, ids());
    expect(hid.done).toBe('payee-hidden');
    expect(stateOf(hid).get('CAFE')?.enabled).toBe(false);
    const shown = record(hid.log, { hidePayee: 'CAFE', hidden: false }, synced, { ...ids(), actId: () => 'ACT-SHOW' });
    expect(shown.done).toBe('payee-shown');
    expect(stateOf(shown).get('CAFE')?.enabled).toBe(true);
  });

  it('adds, changes and removes a rule, keeping its operator, and undoes each', () => {
    const added = record(
      emptyLog(),
      { addPayeeRule: 'MART', operator: 'Starts with', operand: ' AMZN ' },
      synced,
      ids(),
    );
    expect(added.done).toBe('payee-rule-saved');
    expect(stateOf(added).get('ID1')).toMatchObject({
      entityType: 'payeeStringCondition',
      operator: 'Starts with',
      operand: 'AMZN',
      parentPayeeId: 'MART',
      isTombstone: false,
    });
    // Not uploaded yet, so undoing it leaves nothing to send.
    expect(fold(synced, toggle(added.log, added.entry, synced, ids())!.log).entities.has('ID1')).toBe(false);

    const edited = record(emptyLog(), { editPayeeRule: 'R2', operator: 'Ends with', operand: 'Shop' }, synced, ids());
    expect(stateOf(edited).get('R2')).toMatchObject({ operator: 'Ends with', operand: 'Shop', parentPayeeId: 'SHOP' });
    expect(fold(synced, toggle(edited.log, edited.entry, synced, ids())!.log).entities.get('R2')).toMatchObject({
      operator: 'Contains',
      operand: 'shop',
    });
    expect(
      record(emptyLog(), { editPayeeRule: 'R2', operator: 'Contains', operand: 'shop' }, synced, ids()).entry,
    ).toBe('');

    const removed = record(emptyLog(), { removePayeeRule: 'R1' }, synced, ids());
    expect(removed.done).toBe('payee-rule-removed');
    expect(stateOf(removed).get('R1')?.isTombstone).toBe(true);
    const back = fold(synced, toggle(removed.log, removed.entry, synced, ids())!.log).entities.get('R1');
    expect(back?.isTombstone).toBeFalsy();
    expect(back).toMatchObject({ operator: 'Is', parentPayeeId: 'CAFE' });
  });

  it('refuses a rule with no text to match', () => {
    expect(record(emptyLog(), { addPayeeRule: 'MART', operator: 'Contains', operand: '  ' }, synced, ids()).done).toBe(
      'payee-rule-invalid',
    );
    expect(record(emptyLog(), { editPayeeRule: 'R2', operator: 'Contains', operand: '' }, synced, ids()).done).toBe(
      'payee-rule-invalid',
    );
  });

  it('renames the payees of transactions its rules match, combining them into it, as Rename Existing does', () => {
    const more = new Map(synced);
    more.set('SHOP2', { entityType: 'payee', entityId: 'SHOP2', name: 'Shop on Main', enabled: true } as Entity);
    more.set('T4', {
      entityType: 'transaction',
      entityId: 'T4',
      accountId: 'ACC',
      payeeId: 'SHOP2',
      amount: -3,
      date: '2026-01-04',
    } as Entity);
    // A payee no transaction has is left as it is, as desktop finds the payees from the transactions.
    more.set('IDLE', { entityType: 'payee', entityId: 'IDLE', name: 'Idle Shop', enabled: true } as Entity);
    const out = record(emptyLog(), { renameExisting: 'SHOP' }, more, ids());
    expect(out.done).toBe('payees-renamed');
    const e = stateOf(out, more);
    expect(e.get('SHOP2')?.isTombstone).toBe(true);
    expect(e.get('T4')?.payeeId).toBe('SHOP');
    expect(e.get('IDLE')?.isTombstone).toBeFalsy();
    expect(e.get('MART')?.isTombstone).toBeFalsy();
    expect(record(emptyLog(), { renameExisting: 'MART' }, synced, ids()).done).toBe('payees-none-to-rename');
  });

  it('sets the category a payee fills in, and refuses one not in the budget', () => {
    const cats = new Map(synced);
    cats.set('FOOD', { entityType: 'category', entityId: 'FOOD', name: 'Groceries' } as Entity);
    const out = record(emptyLog(), { payeeCategory: 'MART', categoryId: 'FOOD' }, cats, ids());
    expect(out.done).toBe('payee-category-saved');
    expect(stateOf(out, cats).get('MART')?.autoFillCategoryId).toBe('FOOD');
    expect(
      stateOf(
        record(emptyLog(), { payeeCategory: 'MART', categoryId: 'Category/__ImmediateIncome__' }, cats, ids()),
        cats,
      ).get('MART')?.autoFillCategoryId,
    ).toBe('Category/__ImmediateIncome__');
    expect(record(emptyLog(), { payeeCategory: 'MART', categoryId: 'GONE' }, cats, ids()).entry).toBe('');
  });

  it('learns the category, memo and amount of each transaction entered with it, as updateAutoFillSettings does', () => {
    const budget = new Map(synced).set('ACC', {
      entityType: 'account',
      entityId: 'ACC',
      accountName: 'Bank',
      onBudget: true,
    } as Entity);
    const draft = {
      accountId: 'ACC',
      transferAccountId: null,
      date: '2026-03-01',
      amount: -12,
      categoryId: 'FOOD',
      memo: ' lunch ',
      cleared: false,
      flag: null,
    };
    const next = ids();
    const entered = record(emptyLog(), { add: { ...draft, payee: { id: 'MART', name: 'Mart' } } }, budget, next);
    expect(stateOf(entered, budget).get('MART')).toMatchObject({
      autoFillCategoryId: 'FOOD',
      autoFillMemo: 'lunch',
      autoFillAmount: -12,
    });
    // No category keeps the one it had; no memo is learned as none.
    const plain = record(
      entered.log,
      { add: { ...draft, payee: { id: 'MART', name: 'Mart' }, categoryId: null, memo: '', amount: 3 } },
      budget,
      next,
    );
    expect(stateOf(plain, budget).get('MART')).toMatchObject({
      autoFillCategoryId: 'FOOD',
      autoFillMemo: null,
      autoFillAmount: 3,
    });
    // A hidden payee, and a schedule's transaction entered as desktop's scheduler does, leave the payee as it was.
    const hidden = new Map(budget).set('MART', { ...(budget.get('MART') as Entity), enabled: false });
    expect(
      stateOf(
        record(emptyLog(), { add: { ...draft, payee: { id: 'MART', name: 'Mart' } } }, hidden, ids()),
        hidden,
      ).get('MART')?.autoFillMemo,
    ).toBeUndefined();
    const fromSchedule = record(
      emptyLog(),
      { add: { ...draft, payee: { id: 'MART', name: 'Mart' }, entered: { accepted: false, on: '2026-03-01' } } },
      budget,
      ids(),
    );
    expect(stateOf(fromSchedule, budget).get('MART')?.autoFillMemo).toBeUndefined();
  });
});

describe('combining a payee with locations', () => {
  it('moves its locations to the payee kept, as mergePayee does', () => {
    const located = new Map(synced);
    located.set('L1', {
      entityType: 'location',
      entityId: 'L1',
      parentPayeeId: 'SHOP',
      latitude: 1,
      longitude: 2,
    } as Entity);
    located.set('L2', {
      entityType: 'location',
      entityId: 'L2',
      parentPayeeId: 'CAFE',
      latitude: 3,
      longitude: 4,
    } as Entity);
    const out = record(emptyLog(), { renamePayee: 'SHOP', name: 'Mart' }, located, ids());
    expect(out.done).toBe('payee-combined');
    const e = stateOf(out, located);
    expect(e.get('L1')).toMatchObject({ parentPayeeId: 'MART', latitude: 1, longitude: 2 });
    expect(e.get('L1')?.isTombstone ?? false).toBe(false);
    expect(e.get('L2')?.parentPayeeId).toBe('CAFE');
  });
});
