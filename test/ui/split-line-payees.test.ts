// A split line's own payee as both views' editors send it: the phone's Payee row on each line
// (src/ui/sheets/entry/entry-form.ts) and the desktop register's payee cell (src/desktop/model/register.ts). A line left
// alone says nothing of its payee, so the one it has stays.
import { describe, expect, it } from 'vitest';
import { lineEdit, type SplitDraft } from '../../src/desktop/model/register';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { splitChange } from '../../src/engine/edit';
import {
  deriveEntry,
  draftOf,
  type EntryForm,
  entryReducer,
  initialForm,
  ownPayee,
} from '../../src/ui/sheets/entry/entry-form';

const lists = {
  accounts: [
    { id: 'CHK', name: 'Checking', onBudget: true },
    { id: 'SAV', name: 'Savings', onBudget: true },
  ] as never[],
  categories: [{ id: 'FOOD', name: 'Food', group: 'Everyday', income: false }],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
  linePayees: { L1: { id: 'P1', name: 'Bakery' } },
};
const line = (id: string, amount: number) => ({
  id,
  categoryId: 'FOOD',
  amount,
  memo: '',
  transfer: false,
  transferAccountId: null,
});
const split = {
  id: 'T',
  accountId: 'CHK',
  accountName: 'Checking',
  date: '2026-10-01',
  amount: -30,
  payee: 'Market',
  payeeId: 'P2',
  category: 'Split (2)',
  categoryId: 'Category/__Split__',
  transferAccountId: null,
  memo: null,
  cleared: false,
  reconciled: false,
  flag: null,
  split: true,
  state: 'synced',
  lines: [line('L1', -10), line('L2', -20)],
} as unknown as Transaction;

const saved = (f: EntryForm) => draftOf(f, deriveEntry(f, lists as never));

describe('a split line’s payee', () => {
  it('on the phone is sent once picked, and only for the line it was picked for', () => {
    const form = initialForm(split, 'CHK', '2026-10-22');
    expect(form.lines?.map((l) => ownPayee(l, lists)?.name ?? null)).toEqual(['Bakery', null]);
    const picked = [
      { type: 'editLinePayee', index: 1 } as const,
      { type: 'pickLinePayee', payee: { id: null, name: 'Florist' } } as const,
    ].reduce(entryReducer, form);
    expect(picked.pages.at(-1)).toBe('linePayee');
    expect(picked.lines?.map((l) => ownPayee(l, lists)?.name ?? null)).toEqual(['Bakery', 'Florist']);
    const lines = saved(picked).lines;
    expect(lines?.map((l) => l.payee)).toEqual([undefined, { id: null, name: 'Florist' }]);
    // Back to the transaction's.
    const cleared = [
      { type: 'editLinePayee', index: 0 } as const,
      { type: 'pickLinePayee', payee: null } as const,
    ].reduce(entryReducer, form);
    expect(saved(cleared).lines?.map((l) => l.payee)).toEqual([null, undefined]);
  });

  it('on the desktop is a change by itself, and a transfer picked instead takes its place', () => {
    const start: SplitDraft = {
      total: -30,
      lines: split.lines?.map(({ id, categoryId, amount, memo }) => ({ id, categoryId, amount, memo })) ?? [],
    };
    expect(splitChange(split, start.total, start.lines, lists)).toBeNull();
    const payee = { id: null, name: 'Florist' };
    const named = lineEdit(start, 1, { payee }, lists.currency);
    const change = splitChange(split, named.total, named.lines, lists);
    expect(change).toMatchObject({ edit: 'T', set: { lines: [{ id: 'L1' }, { id: 'L2', payee }] } });
    const moved = lineEdit(named, 1, { transferAccountId: 'SAV' }, lists.currency);
    const sent = splitChange(split, moved.total, moved.lines, lists) as { set: { lines: object[] } };
    expect(sent.set.lines[1]).toMatchObject({ transferAccountId: 'SAV' });
    expect(sent.set.lines[1]).not.toHaveProperty('payee');
  });
});
