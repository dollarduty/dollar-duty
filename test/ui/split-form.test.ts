// The entry form's split (src/ui/sheets/entry/entry-form.ts): lines that carry the categories, what is left to assign,
// one blank line taking the rest, and what Save makes of it for the budget.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import {
  deriveEntry,
  draftOf,
  type EntryAction,
  type EntryForm,
  entryReducer,
  initialForm,
} from '../../src/ui/sheets/entry/entry-form';

const lists = {
  accounts: [
    {
      id: 'CHK',
      name: 'Checking',
      onBudget: true,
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
    },
  ],
  categories: [
    { id: 'FOOD', name: 'Food', group: 'Everyday', income: false },
    { id: 'FUN', name: 'Fun', group: 'Everyday', income: false },
  ],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
};
const run = (f: EntryForm, ...actions: EntryAction[]) => actions.reduce(entryReducer, f);
const fresh = () =>
  run(
    initialForm(null, 'CHK', '2026-10-22'),
    { type: 'amount', text: '30' },
    { type: 'pickCategory', categoryId: 'FOOD', income: false },
  );

describe('the split form', () => {
  it('starts with the category on the first line and lets a blank line take the rest', () => {
    const f = run(fresh(), { type: 'split' }, { type: 'line', index: 0, set: { amountText: '12.50' } });
    expect(f.lines?.map((l) => l.categoryId)).toEqual(['FOOD', '']);
    const d = deriveEntry(f, lists);
    expect(d.split).toMatchObject({ amounts: [-12.5, -17.5], remaining: 0, balanced: true });
    expect(d.valid).toBe(true);
    expect(d.missingCategory).toBe(false);
    expect(draftOf(f, d)).toMatchObject({
      amount: -30,
      categoryId: null,
      lines: [
        { id: null, categoryId: 'FOOD', amount: -12.5 },
        { id: null, categoryId: null, amount: -17.5 },
      ],
    });
  });

  it('can’t be saved until the lines add up to the amount', () => {
    let f = run(
      fresh(),
      { type: 'split' },
      { type: 'line', index: 0, set: { amountText: '10' } },
      { type: 'line', index: 1, set: { amountText: '5' } },
    );
    expect(deriveEntry(f, lists).split).toMatchObject({ remaining: -15, balanced: false });
    expect(deriveEntry(f, lists).valid).toBe(false);
    f = run(
      f,
      { type: 'addLine' },
      { type: 'editLineCategory', index: 2 },
      { type: 'pickLineCategory', categoryId: 'FUN', income: false },
    );
    expect(f.lines?.[2].categoryId).toBe('FUN');
    expect(deriveEntry(f, lists).split?.amounts[2]).toBe(-15);
    expect(deriveEntry(f, lists).valid).toBe(true);
    // A line of money in counts against the rest.
    f = run(f, { type: 'line', index: 1, set: { inflow: true } }, { type: 'removeLine', index: 2 });
    expect(deriveEntry(f, lists).split?.remaining).toBe(-25);
  });

  it('keeps an existing split’s line ids, and saving without lines makes it plain', () => {
    const original = {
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
        { id: 'L1', categoryId: 'FOOD', amount: -10, memo: 'a', transfer: false },
        { id: 'L2', categoryId: 'FUN', amount: -20, memo: '', transfer: false },
      ],
    } satisfies Transaction;
    const f = initialForm(original, 'CHK', '2026-10-22');
    expect(draftOf(f, deriveEntry(f, lists)).lines?.map((l) => [l.id, l.amount, l.memo])).toEqual([
      ['L1', -10, 'a'],
      ['L2', -20, ''],
    ]);
    const plain = run(f, { type: 'unsplit' }, { type: 'pickCategory', categoryId: 'FOOD', income: false });
    expect(draftOf(plain, deriveEntry(plain, lists))).toMatchObject({ categoryId: 'FOOD', amount: -30, lines: [] });
  });
});
