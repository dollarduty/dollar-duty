// A split line that transfers to another account, as both views' editors make one: the phone's Transfer To row
// (src/ui/sheets/entry/entry-form.ts) and the shared helpers desktop's split lines save through (src/engine/edit). A line
// to a budget account has no category; one to a tracking account keeps it, as desktop's line to an off-budget account does.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { canSplit, editable, splitChange, transactionDraft } from '../../src/engine/edit';
import {
  deriveEntry,
  draftOf,
  type EntryAction,
  type EntryForm,
  entryReducer,
  initialForm,
} from '../../src/ui/sheets/entry/entry-form';

const account = (id: string, name: string, onBudget: boolean) => ({
  id,
  name,
  onBudget,
  type: 'Checking',
  note: '',
  hidden: false,
  deletable: false,
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  nextCheckNumber: 1,
  toReconcile: [],
  transactions: [],
  more: false,
});
const lists = {
  accounts: [account('CHK', 'Checking', true), account('SAV', 'Savings', true), account('BRK', 'Brokerage', false)],
  categories: [{ id: 'FOOD', name: 'Food', group: 'Everyday', income: false }],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
};
const run = (f: EntryForm, ...actions: EntryAction[]) => actions.reduce(entryReducer, f);
const fresh = () =>
  run(
    initialForm(null, 'CHK', '2026-10-22'),
    { type: 'amount', text: '30' },
    { type: 'pickCategory', categoryId: 'FOOD', income: false },
    { type: 'split' },
    { type: 'line', index: 0, set: { amountText: '10' } },
  );

const split: Transaction = {
  id: 'T',
  accountId: 'CHK',
  accountName: 'Checking',
  date: '2026-10-01',
  amount: -30,
  payee: '',
  payeeId: null,
  category: 'Split (2)',
  categoryId: 'Category/__Split__',
  transferAccountId: null,
  memo: null,
  cleared: false,
  reconciled: false,
  flag: null,
  split: true,
  state: 'synced',
  lines: [
    { id: 'L1', categoryId: 'FOOD', amount: -10, memo: '', transfer: false, transferAccountId: null },
    { id: 'L2', categoryId: null, amount: -20, memo: '', transfer: true, transferAccountId: 'SAV' },
  ],
};

describe('a split line’s transfer on the phone', () => {
  it('is picked for a line, and a line to a budget account loses its category', () => {
    const f = run(
      fresh(),
      { type: 'editLineTo', index: 0 },
      { type: 'pickLineTo', accountId: 'SAV', keepsCategory: false },
    );
    expect(f.lines?.[0]).toMatchObject({ transferTo: 'SAV', categoryId: '' });
    expect(draftOf(f, deriveEntry(f, lists)).lines?.[0]).toMatchObject({
      categoryId: null,
      amount: -10,
      transferAccountId: 'SAV',
    });
  });

  it('to a tracking account keeps its category', () => {
    const f = run(
      fresh(),
      { type: 'editLineTo', index: 0 },
      { type: 'pickLineTo', accountId: 'BRK', keepsCategory: true },
    );
    expect(draftOf(f, deriveEntry(f, lists)).lines?.[0]).toMatchObject({
      categoryId: 'FOOD',
      transferAccountId: 'BRK',
    });
  });

  it('opens on an existing split with its lines’ transfers, and None takes one away', () => {
    const f = initialForm(split, 'CHK', '2026-10-22');
    expect(draftOf(f, deriveEntry(f, lists)).lines?.map((l) => l.transferAccountId ?? null)).toEqual([null, 'SAV']);
    const none = run(f, { type: 'editLineTo', index: 1 }, { type: 'pickLineTo', accountId: '', keepsCategory: true });
    expect(draftOf(none, deriveEntry(none, lists)).lines?.[1].transferAccountId).toBeUndefined();
  });
});

describe('the shared split helpers', () => {
  it('let a split with a transfer line be edited, and its other side keep its amount', () => {
    expect(canSplit(split)).toBe(true);
    expect(editable(split, lists).amount).toBe(true);
    const otherSide: Transaction = {
      ...split,
      id: 'L2_T_0',
      accountId: 'SAV',
      amount: 20,
      split: false,
      lines: undefined,
      categoryId: null,
      transferAccountId: 'CHK',
      splitLine: true,
    };
    expect(editable(otherSide, lists)).toMatchObject({ amount: false, category: false, date: true, memo: true });
  });

  it('save a line retargeted, and drop the category of a line to a budget account', () => {
    const lines = [
      { id: 'L1', categoryId: 'FOOD', amount: -10, memo: '', transferAccountId: 'SAV' },
      { id: 'L2', categoryId: null, amount: -20, memo: '', transferAccountId: 'BRK' },
    ];
    expect(splitChange(split, -30, lines, { ...lists, today: '2026-10-22' } as never)).toEqual({
      edit: 'T',
      set: {
        lines: [
          { id: 'L1', categoryId: null, amount: -10, memo: '', transferAccountId: 'SAV' },
          { id: 'L2', categoryId: null, amount: -20, memo: '', transferAccountId: 'BRK' },
        ],
      },
    });
    // The same lines are no change.
    expect(splitChange(split, -30, split.lines ?? [], lists as never)).toBeNull();
  });

  it('refuse a line to the split’s own account', () => {
    const input = {
      accountId: 'CHK',
      transferTo: null,
      date: '2026-10-01',
      amount: -30,
      payee: null,
      categoryId: null,
      memo: '',
      cleared: false,
      flag: null,
      lines: [
        { id: null, categoryId: 'FOOD', amount: -10, memo: '' },
        { id: null, categoryId: null, amount: -20, memo: '', transferTo: 'CHK' },
      ],
    };
    expect(transactionDraft(input, lists as never)).toEqual({ problem: 'line-transfer' });
    expect(
      splitChange(
        split,
        -30,
        [{ id: 'L1', categoryId: 'FOOD', amount: -30, memo: '', transferAccountId: 'CHK' }],
        lists as never,
      ),
    ).toBeNull();
  });
});
