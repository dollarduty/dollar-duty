// Split transactions (src/engine/budget/changes/record.ts, the `lines` field in src/engine/budget/changes/fields.ts) as desktop's split
// editor makes them: the lines ride inside the transaction, make up its amount, and each keeps its id across edits.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Draft } from '../../src/engine/budget/model/values';
import { SPLIT } from '../../src/engine/core/schema';
import { type Entity, Replica } from '../../src/engine/sync';

const synced = new Map<string, Entity>(
  [
    { entityType: 'account', entityId: 'ACC', accountName: 'Bank', accountType: 'Checking', onBudget: true },
    { entityType: 'account', entityId: 'ACC2', accountName: 'Cash', accountType: 'Cash', onBudget: true },
    { entityType: 'category', entityId: 'FOOD', name: 'Food', masterCategoryId: 'M' },
    { entityType: 'category', entityId: 'FUN', name: 'Fun', masterCategoryId: 'M' },
    { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
    {
      entityType: 'transaction',
      entityId: 'T1',
      accountId: 'ACC',
      payeeId: 'SHOP',
      categoryId: 'FOOD',
      amount: -30,
      date: '2026-01-02',
      cleared: 'Uncleared',
    },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(prefix = ''): Ids {
  let n = 0;
  return { entityId: () => `${prefix}ID${++n}`, actId: () => `${prefix}ACT${++n}`, now: () => 0 };
}
const subs = (e: Entity | undefined) => (e?.subTransactions as Entity[] | undefined) ?? [];
const draft: Draft = {
  accountId: 'ACC',
  transferAccountId: null,
  date: '2026-01-05',
  amount: 0,
  payee: { id: 'SHOP', name: 'Shop' },
  categoryId: null,
  memo: '',
  cleared: false,
  flag: null,
};

describe('splits', () => {
  it('adds a split whose lines make up its amount, as desktop writes one', () => {
    const lines = [
      { id: null, categoryId: 'FOOD', amount: -12.5, memo: ' milk ' },
      { id: null, categoryId: null, amount: -7.5, memo: '' },
    ];
    const out = record(emptyLog(), { add: { ...draft, amount: -1, lines } }, synced, ids());
    expect(out.done).toBe('transaction-saved');
    const t = fold(synced, out.log).entities.get('ID1');
    expect(t).toMatchObject({ categoryId: SPLIT, amount: -20 });
    expect(subs(t).map((s) => [s.entityType, s.parentTransactionId, s.categoryId, s.amount, s.memo])).toEqual([
      ['subTransaction', 'ID1', 'FOOD', -12.5, 'milk'],
      ['subTransaction', 'ID1', null, -7.5, null],
    ]);
    expect(new Set(subs(t).map((s) => s.entityId)).size).toBe(2);
  });

  it('versions each new or changed line before its transaction, as desktop does', () => {
    const r = new Replica({ device: 'B' }, new Map(synced));
    r.write('T1', { subTransactions: [{ entityId: 'S1', entityType: 'subTransaction', amount: -30 }] });
    const t = r.entities.get('T1') as Entity;
    expect(subs(t)[0].entityVersion).toBe('B-1');
    expect(t.entityVersion).toBe('B-2');
    // A line left as it was keeps its version.
    r.write('T1', { subTransactions: [subs(t)[0], { entityId: 'S2', entityType: 'subTransaction', amount: 0 }] });
    expect(subs(r.entities.get('T1')).map((s) => s.entityVersion)).toEqual(['B-1', 'B-3']);
  });

  it('splits a transaction, edits its lines keeping their ids, and undoes each', () => {
    const first = record(
      emptyLog(),
      {
        edit: 'T1',
        set: {
          lines: [
            { id: null, categoryId: 'FOOD', amount: -20, memo: '' },
            { id: null, categoryId: 'FUN', amount: -15, memo: '' },
          ],
        },
      },
      synced,
      ids(),
    );
    expect(first.done).toBe('changes-saved');
    const e1 = fold(synced, first.log).entities;
    expect(e1.get('T1')).toMatchObject({ categoryId: SPLIT, amount: -35 });
    const [a, b] = subs(e1.get('T1')).map((s) => s.entityId);

    const second = record(
      first.log,
      {
        edit: 'T1',
        set: {
          lines: [
            { id: b, categoryId: 'FUN', amount: -5, memo: 'later' },
            { id: null, categoryId: 'FOOD', amount: -1, memo: '' },
          ],
        },
      },
      synced,
      ids('X'),
    );
    const t2 = fold(synced, second.log).entities.get('T1');
    expect(t2?.amount).toBe(-6);
    expect(subs(t2)[0]).toMatchObject({ entityId: b, amount: -5, memo: 'later' });
    expect(subs(t2).map((s) => s.entityId)).not.toContain(a);

    const back = toggle(second.log, second.entry, synced, ids('U'));
    expect(back?.refused).toBeUndefined();
    const u = fold(synced, back!.log).entities.get('T1');
    expect(subs(u).map((s) => [s.categoryId, s.amount])).toEqual([
      ['FOOD', -20],
      ['FUN', -15],
    ]);
    const plain = toggle(back!.log, first.entry, synced, ids('V'));
    const p = fold(synced, plain!.log).entities.get('T1');
    expect(p).toMatchObject({ categoryId: 'FOOD', amount: -30 });
    expect(subs(p)).toEqual([]);
  });

  it('makes a split a plain transaction again only with a category', () => {
    const split = new Map(synced);
    split.set('T2', {
      entityType: 'transaction',
      entityId: 'T2',
      accountId: 'ACC',
      categoryId: SPLIT,
      amount: -9,
      date: '2026-01-03',
      subTransactions: [{ entityId: 'L1', entityType: 'subTransaction', categoryId: 'FOOD', amount: -9 }],
    } as Entity);
    expect(record(emptyLog(), { edit: 'T2', set: { lines: [] } }, split, ids()).entry).toBe('');
    const out = record(emptyLog(), { edit: 'T2', set: { lines: [], categoryId: 'FUN', amount: -9 } }, split, ids());
    expect(fold(split, out.log).entities.get('T2')).toMatchObject({
      categoryId: 'FUN',
      amount: -9,
      subTransactions: [],
    });
    // Its amount alone follows its lines.
    expect(record(emptyLog(), { edit: 'T2', set: { amount: -4 } }, split, ids()).entry).toBe('');
    expect(record(emptyLog(), { edit: 'T2', set: { memo: 'note' } }, split, ids()).done).toBe('changes-saved');
  });

  it('edits a split that moves money to an account (P.4), and never splits a transfer', () => {
    const split = new Map(synced);
    split.set('T3', {
      entityType: 'transaction',
      entityId: 'T3',
      accountId: 'ACC',
      categoryId: SPLIT,
      amount: -9,
      date: '2026-01-03',
      subTransactions: [
        {
          entityId: 'L1',
          entityType: 'subTransaction',
          targetAccountId: 'ACC2',
          transferTransactionId: 'X',
          amount: -9,
        },
      ],
    } as Entity);
    expect(record(emptyLog(), { edit: 'T3', set: { memo: 'x' } }, split, ids()).done).toBe('changes-saved');
    const lines = [{ id: null, categoryId: 'FOOD', amount: -1, memo: '' }];
    expect(record(emptyLog(), { add: { ...draft, transferAccountId: 'ACC2', lines } }, synced, ids()).entry).toBe('');
    expect(
      record(emptyLog(), { add: { ...draft, lines: [{ ...lines[0], categoryId: SPLIT }] } }, synced, ids()).entry,
    ).toBe('');
  });

  it('brings a deleted split back with its lines under new ids', () => {
    const added = record(
      emptyLog(),
      {
        add: {
          ...draft,
          lines: [
            { id: null, categoryId: 'FOOD', amount: -3, memo: '' },
            { id: null, categoryId: 'FUN', amount: -4, memo: '' },
          ],
        },
      },
      synced,
      ids(),
    );
    const sent = new Map(fold(synced, added.log).entities);
    const del = record(emptyLog(), { remove: 'ID1' }, sent, ids('D'));
    const gone = new Map(fold(sent, del.log).entities);
    const back = toggle({ ...del.log, steps: [] }, del.entry, gone, ids('B'))!;
    const all = fold(gone, back.log).entities;
    const revived = [...all.values()].find(
      (e) => e.entityType === 'transaction' && !e.isTombstone && e.categoryId === SPLIT,
    )!;
    expect(revived.entityId).not.toBe('ID1');
    expect(subs(revived).map((s) => s.amount)).toEqual([-3, -4]);
    const old = new Set(subs(all.get('ID1')).map((s) => s.entityId));
    expect(subs(revived).some((s) => old.has(s.entityId))).toBe(false);
  });
});
