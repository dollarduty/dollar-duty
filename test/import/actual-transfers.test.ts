// Which transfers of an Actual export are linked, and with what day (src/engine/import/actual-transfers.ts).
import { describe, expect, it } from 'vitest';
import type { ActualSplit, ActualTransaction } from '../../src/engine/import';
import { pairTransfers } from '../../src/engine/import/actual-transfers';

const ON_BUDGET = new Map([
  ['Bank', true],
  ['Pocket', true],
  ['Shares', false],
  ['Bonds', false],
]);

const line = (id: string, amount: number, more: Partial<ActualSplit> = {}): ActualSplit => ({
  id,
  amount,
  categoryId: null,
  payeeId: null,
  memo: '',
  cleared: true,
  reconciled: false,
  transferId: null,
  transferAccountId: null,
  ...more,
});
const transaction = (
  id: string,
  accountId: string,
  amount: number,
  more: Partial<ActualTransaction> = {},
): ActualTransaction => ({
  ...line(id, amount),
  accountId,
  date: '2026-12-03',
  startingBalance: false,
  importedId: null,
  importedPayee: null,
  scheduleId: null,
  isSplit: false,
  splits: [],
  ...more,
});

/** 5.00 from Bank to Pocket, `a` to `b`, each side changed as given. */
const pair = (a: Partial<ActualTransaction> = {}, b: Partial<ActualTransaction> = {}) => [
  transaction('a', 'Bank', -500, { transferId: 'b', transferAccountId: 'Pocket', ...a }),
  transaction('b', 'Pocket', 500, { transferId: 'a', transferAccountId: 'Bank', ...b }),
];
/** A split in `from` with a line `l` that moves 5.00 to the transaction `b` in `to`, its other line spent. */
const splitTo = (from: string, to: string, l: Partial<ActualSplit> = {}, b: Partial<ActualTransaction> = {}) => [
  transaction('a', from, -800, {
    isSplit: true,
    splits: [
      line('l', -500, { transferId: 'b', transferAccountId: to, ...l }),
      line('spent', -300, { categoryId: 'food' }),
    ],
  }),
  transaction('b', to, 500, { transferId: 'l', transferAccountId: from, ...b }),
];
/** The day each transaction gets, whichever of them is met first. */
const days = (transactions: ActualTransaction[]) => {
  const inOrder = (list: ActualTransaction[]) => {
    const { dateOf, redated } = pairTransfers(list, ON_BUDGET);
    return { days: Object.fromEntries(list.map((t) => [t.id, dateOf(t)])), redated };
  };
  const got = inOrder(transactions);
  expect(inOrder([...transactions].reverse())).toEqual(got);
  return got;
};

describe('pairing an Actual export’s transfers', () => {
  it('says what each side is linked to: where it is, not where its payee says', () => {
    const { otherSide, unlinked } = pairTransfers(
      pair({ memo: 'Cash', transferAccountId: 'Shares' }, { memo: 'In' }),
      ON_BUDGET,
    );
    expect(otherSide('a')).toEqual({ id: 'b', accountId: 'Pocket', isLine: false, categoryId: null, memo: 'In' });
    expect(otherSide('b')).toEqual({ id: 'a', accountId: 'Bank', isLine: false, categoryId: null, memo: 'Cash' });
    expect(unlinked).toBe(0);
  });

  it('links a split’s line, and not the split', () => {
    const { otherSide, unlinked } = pairTransfers(splitTo('Bank', 'Pocket'), ON_BUDGET);
    expect(otherSide('l')).toMatchObject({ id: 'b', accountId: 'Pocket', isLine: false });
    expect(otherSide('b')).toMatchObject({ id: 'l', accountId: 'Bank', isLine: true });
    expect(otherSide('a')).toBeUndefined();
    expect(otherSide('spent')).toBeUndefined();
    expect(unlinked).toBe(0);
  });

  it.each<[string, ActualTransaction[], number]>([
    ['the amounts differ', pair({ amount: -600 }), 2],
    ['the other side is missing', pair().slice(0, 1), 1],
    ['the other side names another', pair({}, { transferId: 'c' }), 2],
    ['both sides are in one account', pair({}, { accountId: 'Bank' }), 2],
    ['a side in the budget has a category', pair({}, { categoryId: 'food' }), 2],
    ['a side is itself a split', pair({}, { isSplit: true, splits: [line('x', 500)] }), 1],
    [
      'both sides are split lines',
      [
        transaction('a', 'Bank', -500, {
          isSplit: true,
          splits: [line('x', -500, { transferId: 'y', transferAccountId: 'Pocket' })],
        }),
        transaction('b', 'Pocket', 500, {
          isSplit: true,
          splits: [line('y', 500, { transferId: 'x', transferAccountId: 'Bank' })],
        }),
      ],
      2,
    ],
    ['a split off the budget moves money into it', splitTo('Shares', 'Bank'), 2],
  ])('links neither side when %s, and counts those Actual has as transfers', (_, transactions, count) => {
    const paired = pairTransfers(transactions, ON_BUDGET);
    for (const x of transactions.flatMap((t) => [t, ...t.splits])) expect(paired.otherSide(x.id), x.id).toBeUndefined();
    expect(paired.unlinked).toBe(count);
  });

  it('links money leaving the budget with its category, on a transaction or a split’s line', () => {
    const plain = pairTransfers(pair({ categoryId: 'food' }, { accountId: 'Shares' }), ON_BUDGET);
    expect(plain.otherSide('b')).toMatchObject({ id: 'a', categoryId: 'food' });
    const split = pairTransfers(splitTo('Bank', 'Shares', { categoryId: 'food' }), ON_BUDGET);
    expect(split.otherSide('b')).toMatchObject({ id: 'l', categoryId: 'food' });
  });

  it('gives both sides one day: the budget’s, else the one the money left', () => {
    const early = { date: '2026-11-30' };
    expect(days(pair())).toEqual({ days: { a: '2026-12-03', b: '2026-12-03' }, redated: 0 });
    expect(days(pair(early))).toEqual({ days: { a: '2026-11-30', b: '2026-11-30' }, redated: 1 });
    expect(days(pair({ ...early, accountId: 'Shares' }))).toEqual({
      days: { a: '2026-12-03', b: '2026-12-03' },
      redated: 1,
    });
    expect(days(pair({ ...early, accountId: 'Shares' }, { accountId: 'Bonds' })).days.b).toBe('2026-11-30');
  });

  it('gives a split’s day to the other side, even where that is the one the money left', () => {
    const late = { date: '2026-12-09' };
    expect(days(splitTo('Bank', 'Pocket', {}, late)).days).toEqual({ a: '2026-12-03', b: '2026-12-03' });
    const into = splitTo('Bank', 'Pocket', { amount: 500 }, { ...late, amount: -500 });
    expect(days(into)).toEqual({ days: { a: '2026-12-03', b: '2026-12-03' }, redated: 1 });
  });

  it('leaves two unlinked sides their own days', () => {
    expect(days(pair({ date: '2026-11-30', amount: -600 }))).toEqual({
      days: { a: '2026-11-30', b: '2026-12-03' },
      redated: 0,
    });
  });
});
