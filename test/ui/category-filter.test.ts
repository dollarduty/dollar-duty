// Activity's category filter (src/ui/tabs/activity/category-filter.ts): which rows show for the categories chosen.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { inCategories, TRANSFERS } from '../../src/ui/tabs/activity/category-filter';

const tx = (id: string, t: Partial<Transaction>): Transaction => ({
  id,
  accountId: 'a',
  accountName: 'A',
  date: '2026-10-01',
  amount: -10,
  payee: '',
  payeeId: null,
  category: '',
  categoryId: null,
  transferAccountId: null,
  memo: null,
  cleared: true,
  reconciled: false,
  flag: null,
  split: false,
  state: 'synced',
  ...t,
});

describe('the category filter', () => {
  const rows = [
    tx('food', { categoryId: 'FOOD' }),
    tx('rent', { categoryId: 'RENT' }),
    tx('move', { transferAccountId: 'b' }),
    tx('loan', { transferAccountId: 'off', categoryId: 'RENT' }),
    tx('split', {
      split: true,
      categoryId: 'Category/__Split__',
      amount: -30,
      lines: [
        { id: 'L1', categoryId: 'FOOD', amount: -12.5, memo: '', transfer: false },
        { id: 'L2', categoryId: 'RENT', amount: -7.5, memo: '', transfer: false },
        { id: 'L3', categoryId: null, amount: -10, memo: '', transfer: true },
      ],
    }),
  ];
  const ids = (chosen: string[]) => inCategories(rows, new Set(chosen)).map((t) => [t.id, t.amount]);

  it('shows everything when nothing is chosen', () => {
    expect(inCategories(rows, new Set())).toBe(rows);
  });

  it("shows a split when any line is in a chosen category, with only those lines' total", () => {
    expect(ids(['FOOD'])).toEqual([
      ['food', -10],
      ['split', -12.5],
    ]);
    expect(ids(['FOOD', 'RENT'])).toEqual([
      ['food', -10],
      ['rent', -10],
      ['loan', -10],
      ['split', -20],
    ]);
  });

  it('selects transfers, which carry no category, with Transfers', () => {
    expect(ids([TRANSFERS])).toEqual([
      ['move', -10],
      ['split', -10],
    ]);
  });
});
