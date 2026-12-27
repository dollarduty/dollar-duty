// Splits with a transfer line, written as YNAB 4 desktop writes them. Desktop's own diffs
// (YNAB 4 saving its split editor) show the shapes asserted here:
// - a transfer line has targetAccountId and transferTransactionId "<line>_T_0"; its other side is the transaction
//   "<line>_T_0" in the target account, paid to "Payee/Transfer:<split's account>", with the line's memo, the negated
//   amount and the split's date, uncleared and approved;
// - a retargeted line's other side keeps its id and moves account; a line removed, or no longer a transfer, has its other
//   side deleted; deleting the split deletes them all;
// - a line to an off-budget account keeps its category;
// - a scheduled split's transfer line names no other side; entering it makes lines "<entered>_<n>" and other sides
//   "<entered>_<n>_T_0", approved, with no dateEnteredFromSchedule;
// - from the other side's own register its date goes to the split and its memo to the line. Its amount desktop gives the
//   line and not the split (the lines then don't add up), so Dollar Duty changes amounts only in the split.
import { describe, expect, it } from 'vitest';
import { context, draftOf } from '../../src/engine/budget/changes/records';
import type { Line } from '../../src/engine/budget/model/values';
import { emptyLog, fold, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { type Change, record, toggle } from '../../src/engine/budget/changes/record';
import { Replica, type Entity } from '../../src/engine/sync';

const SPLIT = 'Category/__Split__';

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const base = (): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Savings',
        accountType: 'Savings',
        onBudget: true,
        sortableIndex: 2,
      },
      {
        entityType: 'account',
        entityId: 'WAL',
        accountName: 'Wallet',
        accountType: 'Cash',
        onBudget: true,
        sortableIndex: 3,
      },
      {
        entityType: 'account',
        entityId: 'BRK',
        accountName: 'Brokerage',
        accountType: 'Investment',
        onBudget: false,
        sortableIndex: 4,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'Payee/Transfer:ACC', name: 'Transfer : Bank', enabled: true },
      { entityType: 'payee', entityId: 'CAFE', name: 'Cafe', enabled: true },
    ].map((e) => [e.entityId, e as Entity]),
  );

/** Desktop's own split from the probe's first step: a category line and a transfer line to Savings. */
const withSplit = (): Map<string, Entity> => {
  const m = base();
  for (const e of [
    {
      entityType: 'transaction',
      entityId: 'P',
      accountId: 'ACC',
      date: '2026-10-20',
      amount: -100,
      payeeId: 'CAFE',
      categoryId: SPLIT,
      cleared: 'Uncleared',
      accepted: true,
      memo: null,
      flag: null,
      targetAccountId: null,
      transferTransactionId: null,
      subTransactions: [
        {
          entityType: 'subTransaction',
          entityId: 'L1',
          parentTransactionId: 'P',
          amount: -40,
          categoryId: 'FOOD',
          memo: null,
          targetAccountId: null,
          transferTransactionId: null,
          isTombstone: false,
        },
        {
          entityType: 'subTransaction',
          entityId: 'L2',
          parentTransactionId: 'P',
          amount: -60,
          categoryId: null,
          memo: null,
          targetAccountId: 'SAV',
          transferTransactionId: 'L2_T_0',
          isTombstone: false,
        },
      ],
    },
    {
      entityType: 'transaction',
      entityId: 'L2_T_0',
      accountId: 'SAV',
      date: '2026-10-20',
      amount: 60,
      payeeId: 'Payee/Transfer:ACC',
      categoryId: null,
      memo: null,
      cleared: 'Uncleared',
      accepted: true,
      flag: null,
      targetAccountId: 'ACC',
      transferTransactionId: 'L2',
      isTombstone: false,
    },
  ])
    m.set(e.entityId, e as Entity);
  return m;
};

const folded = (synced: Map<string, Entity>, log: Log) => fold(synced, log).entities;
const live = (e: Map<string, Entity>, id: string) => (e.get(id)?.isTombstone ? undefined : e.get(id));
const subs = (e: Map<string, Entity>, id: string) =>
  ((e.get(id)?.subTransactions as Entity[] | null | undefined) ?? []).filter((s) => !s.isTombstone);
const lines = (synced: Map<string, Entity>, id: string): Line[] =>
  draftOf(context(new Replica({ device: 'phone' }, synced)), synced.get(id) as Entity).lines ?? [];

/** What desktop's register would find: every transfer line's other side live and its mirror, and no other side orphaned. */
function consistent(e: Map<string, Entity>) {
  const pointedAt = new Set<string>();
  for (const t of e.values()) {
    if (t.entityType !== 'transaction' || t.isTombstone || t.categoryId !== SPLIT) continue;
    expect(Number(t.amount)).toBeCloseTo(subs(e, t.entityId).reduce((n, s) => n + Number(s.amount), 0));
    for (const s of subs(e, t.entityId)) {
      if (!s.targetAccountId) {
        expect(s.transferTransactionId ?? null).toBeNull();
        continue;
      }
      const other = live(e, String(s.transferTransactionId));
      expect(other, `other side of ${s.entityId}`).toBeDefined();
      expect(other).toMatchObject({
        accountId: s.targetAccountId,
        date: t.date,
        amount: -Number(s.amount),
        memo: s.memo ?? null,
        targetAccountId: t.accountId,
        transferTransactionId: s.entityId,
        payeeId: `Payee/Transfer:${t.accountId}`,
      });
      pointedAt.add(String(s.transferTransactionId));
    }
  }
  const lineIds = new Set(
    [...e.values()].flatMap((t) =>
      t.entityType === 'transaction' && !t.isTombstone ? subs(e, t.entityId).map((s) => s.entityId) : [],
    ),
  );
  for (const t of e.values()) {
    if (t.entityType !== 'transaction' || t.isTombstone || !t.transferTransactionId) continue;
    if (
      lineIds.has(String(t.transferTransactionId)) ||
      e.get(String(t.transferTransactionId))?.entityType !== 'transaction'
    )
      expect(pointedAt.has(t.entityId), `${t.entityId} is pointed at`).toBe(true);
  }
}

describe('a split with a transfer line, added', () => {
  it('writes the line and its other side as desktop does', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      {
        add: {
          accountId: 'ACC',
          transferAccountId: null,
          date: '2026-10-20',
          amount: 0,
          payee: { id: 'CAFE', name: 'Cafe' },
          categoryId: null,
          memo: '',
          cleared: false,
          flag: null,
          lines: [
            { id: null, categoryId: 'FOOD', amount: -40, memo: '' },
            { id: null, categoryId: 'FOOD', amount: -60, memo: 'to savings', transferAccountId: 'SAV' },
          ],
        },
      },
      synced,
      ids(),
    );
    expect(out.done).toBe('transaction-saved');
    const e = folded(synced, out.log);
    const parent = [...e.values()].find((t) => t.entityType === 'transaction' && t.categoryId === SPLIT) as Entity;
    const [food, transfer] = subs(e, parent.entityId);
    expect(food).toMatchObject({ categoryId: 'FOOD', targetAccountId: null, transferTransactionId: null });
    // A line to an on-budget account has no category, as a transfer between them has none.
    expect(transfer).toMatchObject({
      categoryId: null,
      targetAccountId: 'SAV',
      transferTransactionId: `${transfer.entityId}_T_0`,
      memo: 'to savings',
      amount: -60,
    });
    expect(e.get(`${transfer.entityId}_T_0`)).toMatchObject({
      entityType: 'transaction',
      accountId: 'SAV',
      date: '2026-10-20',
      amount: 60,
      memo: 'to savings',
      payeeId: 'Payee/Transfer:ACC',
      categoryId: null,
      cleared: 'Uncleared',
      accepted: true,
      flag: null,
      targetAccountId: 'ACC',
      transferTransactionId: transfer.entityId,
      isTombstone: false,
    });
    expect(parent.amount).toBe(-100);
    consistent(e);
  });

  it('keeps a line’s category when the money leaves the budget, as desktop’s line to an off-budget account does', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      {
        add: {
          accountId: 'ACC',
          transferAccountId: null,
          date: '2026-10-22',
          amount: 0,
          payee: null,
          categoryId: null,
          memo: '',
          cleared: false,
          flag: null,
          lines: [
            { id: null, categoryId: 'FOOD', amount: -8, memo: '', transferAccountId: 'BRK' },
            { id: null, categoryId: null, amount: -9, memo: '', transferAccountId: 'BRK' },
          ],
        },
      },
      synced,
      ids(),
    );
    const e = folded(synced, out.log);
    const parent = [...e.values()].find((t) => t.categoryId === SPLIT) as Entity;
    expect(subs(e, parent.entityId).map((s) => [s.categoryId, s.targetAccountId])).toEqual([
      ['FOOD', 'BRK'],
      [null, 'BRK'],
    ]);
    consistent(e);
  });

  it('is refused when a line goes to the split’s own account, or to no account', () => {
    const synced = base();
    for (const to of ['ACC', 'FOOD', 'NOPE']) {
      const out = record(
        emptyLog(),
        {
          add: {
            accountId: 'ACC',
            transferAccountId: null,
            date: '2026-10-22',
            amount: 0,
            payee: null,
            categoryId: null,
            memo: '',
            cleared: false,
            flag: null,
            lines: [
              { id: null, categoryId: 'FOOD', amount: -8, memo: '' },
              { id: null, categoryId: null, amount: -9, memo: '', transferAccountId: to },
            ],
          },
        },
        synced,
        ids(),
      );
      expect(out.log.acts).toEqual([]);
    }
  });
});

describe('a split with a transfer line, edited', () => {
  const edit = (synced: Map<string, Entity>, set: Line[]) =>
    record(emptyLog(), { edit: 'P', set: { lines: set } }, synced, ids());

  it('moves the other side’s amount and memo with the line', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    const out = edit(synced, [l1, { ...l2, amount: -50, memo: 'to savings' }]);
    expect(out.done).toBe('changes-saved');
    const e = folded(synced, out.log);
    expect(e.get('L2_T_0')).toMatchObject({ amount: 50, memo: 'to savings', accountId: 'SAV' });
    expect(e.get('P')?.amount).toBe(-90);
    consistent(e);
  });

  it('keeps the other side’s id when the line goes to another account, and moves it there', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    const e = folded(synced, edit(synced, [l1, { ...l2, transferAccountId: 'WAL' }]).log);
    expect(subs(e, 'P')[1]).toMatchObject({ targetAccountId: 'WAL', transferTransactionId: 'L2_T_0' });
    expect(e.get('L2_T_0')).toMatchObject({ accountId: 'WAL', isTombstone: false, payeeId: 'Payee/Transfer:ACC' });
    consistent(e);
  });

  it('makes the other side of a new transfer line, and of a category line made a transfer', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    const e = folded(
      synced,
      edit(synced, [
        { ...l1, transferAccountId: 'WAL' },
        l2,
        { id: null, categoryId: null, amount: -10, memo: '', transferAccountId: 'WAL' },
      ]).log,
    );
    const [a, , c] = subs(e, 'P');
    expect(a).toMatchObject({
      entityId: 'L1',
      categoryId: null,
      targetAccountId: 'WAL',
      transferTransactionId: 'L1_T_0',
    });
    expect(e.get('L1_T_0')).toMatchObject({ accountId: 'WAL', amount: 40 });
    expect(e.get(`${c.entityId}_T_0`)).toMatchObject({ accountId: 'WAL', amount: 10 });
    consistent(e);
  });

  it('deletes the other side of a line made a category line again, or removed', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    for (const now of [
      [l1, { ...l2, categoryId: 'FOOD', transferAccountId: undefined }],
      [l1, { id: null, categoryId: 'FOOD', amount: -60, memo: '' }],
    ]) {
      const e = folded(synced, edit(synced, now).log);
      expect(e.get('L2_T_0')?.isTombstone).toBe(true);
      expect(subs(e, 'P').every((s) => !s.targetAccountId)).toBe(true);
      consistent(e);
    }
  });

  it('takes its other sides along to a new date', () => {
    const synced = withSplit();
    const e = folded(synced, record(emptyLog(), { edit: 'P', set: { date: '2026-10-25' } }, synced, ids()).log);
    expect(e.get('L2_T_0')?.date).toBe('2026-10-25');
    consistent(e);
  });

  it('is made a plain transaction again, and its other side goes', () => {
    const synced = withSplit();
    const e = folded(
      synced,
      record(emptyLog(), { edit: 'P', set: { lines: [], categoryId: 'FOOD', amount: -100 } }, synced, ids()).log,
    );
    expect(e.get('P')?.categoryId).toBe('FOOD');
    expect(e.get('L2_T_0')?.isTombstone).toBe(true);
    consistent(e);
  });

  it('is undone and redone with its other sides', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    const i = ids();
    const out = record(
      emptyLog(),
      { edit: 'P', set: { lines: [l1, { ...l2, transferAccountId: undefined, categoryId: 'FOOD' }] } },
      synced,
      i,
    );
    const undone = toggle(out.log, out.log.acts[0].id, synced, i);
    expect(undone?.refused).toBeUndefined();
    // Undone straight after, the two cancel out: the budget is as it was, the first other side included.
    const e = folded(synced, undone?.log as Log);
    expect(subs(e, 'P')[1]).toMatchObject({ targetAccountId: 'SAV', transferTransactionId: 'L2_T_0' });
    expect(e.get('L2_T_0')?.isTombstone).toBe(false);
    consistent(e);
    const redone = folded(synced, toggle(undone?.log as Log, out.log.acts[0].id, synced, i)?.log as Log);
    expect(redone.get('L2_T_0')?.isTombstone).toBe(true);
    consistent(redone);
  });

  it('made a transfer again after its other side was deleted, takes the next id free, as desktop’s id creator does', () => {
    const synced = withSplit();
    const [l1, l2] = lines(synced, 'P');
    const once = folded(synced, edit(synced, [l1, { ...l2, categoryId: 'FOOD', transferAccountId: undefined }]).log);
    const again = folded(
      once,
      edit(once, [l1, { ...lines(once, 'P')[1], categoryId: null, transferAccountId: 'SAV' }]).log,
    );
    expect(subs(again, 'P')[1].transferTransactionId).toBe('L2_T_1');
    expect(again.get('L2_T_1')).toMatchObject({ accountId: 'SAV', amount: 60, isTombstone: false });
    consistent(again);
  });
});

describe('a split with a transfer line, deleted', () => {
  it('deletes its other sides, and an undo brings them back', () => {
    const synced = withSplit();
    const i = ids();
    const out = record(emptyLog(), { remove: 'P' }, synced, i);
    expect(out.done).toBe('transaction-deleted');
    const e = folded(synced, out.log);
    expect([e.get('P')?.isTombstone, e.get('L2_T_0')?.isTombstone]).toEqual([true, true]);
    consistent(e);
    const back = folded(synced, toggle(out.log, out.log.acts[0].id, synced, i)?.log as Log);
    const parent = [...back.values()].find((t) => t.categoryId === SPLIT && !t.isTombstone) as Entity;
    expect(subs(back, parent.entityId).map((s) => s.targetAccountId ?? null)).toEqual([null, 'SAV']);
    consistent(back);
  });
});

describe('the other side of a split’s transfer line', () => {
  it('gives its date to the split, and so to the split’s other sides', () => {
    const synced = withSplit();
    const out = record(emptyLog(), { edit: 'L2_T_0', set: { date: '2026-10-23' } }, synced, ids());
    expect(out.done).toBe('changes-saved');
    const e = folded(synced, out.log);
    expect([e.get('P')?.date, e.get('L2_T_0')?.date]).toEqual(['2026-10-23', '2026-10-23']);
    consistent(e);
  });

  it('gives its memo to the line', () => {
    const synced = withSplit();
    const e = folded(synced, record(emptyLog(), { edit: 'L2_T_0', set: { memo: 'from savings' } }, synced, ids()).log);
    expect(subs(e, 'P')[1].memo).toBe('from savings');
    expect(e.get('L2_T_0')?.memo).toBe('from savings');
    consistent(e);
  });

  it.each<[string, Change]>([
    ['its amount changed', { edit: 'L2_T_0', set: { amount: 70 } }],
    ['deleted', { remove: 'L2_T_0' }],
    ['moved to the scheduler', { toSchedule: 'L2_T_0', move: true, today: '2026-11-01' }],
    ['moved to another account', { moveTo: 'WAL', ids: ['L2_T_0'] }],
  ])('isn’t %s: that is done in the split', (_, change) => {
    const out = record(emptyLog(), change, withSplit(), ids());
    expect(out.done).toBe('split-line-side');
    expect(out.log.acts).toEqual([]);
  });

  it('is cleared and flagged on its own side, also from the whole row the editor sends', () => {
    const synced = withSplit();
    const row = draftOf(context(new Replica({ device: 'phone' }, synced)), synced.get('L2_T_0') as Entity);
    for (const set of [{ cleared: true }, { ...row, cleared: true }, { flag: 'Red' }]) {
      const out = record(emptyLog(), { edit: 'L2_T_0', set }, synced, ids());
      const e = folded(synced, out.log);
      if ('cleared' in set) expect(e.get('L2_T_0')?.cleared).toBe('Cleared');
      else expect(e.get('L2_T_0')?.flag).toBe('Red');
      expect(e.get('P')).toEqual(synced.get('P'));
    }
  });
});

describe('a scheduled split with a transfer line', () => {
  const schedule = (synced: Map<string, Entity>, i: Ids) => {
    const out = record(
      emptyLog(),
      {
        addSchedule: {
          accountId: 'ACC',
          transferAccountId: null,
          date: '2026-10-25',
          amount: 0,
          payee: { id: null, name: 'Rent' },
          categoryId: null,
          memo: '',
          flag: null,
          frequency: 'Monthly',
          lines: [
            { id: null, categoryId: 'FOOD', amount: -20, memo: '' },
            { id: null, categoryId: null, amount: -30, memo: '', transferAccountId: 'SAV' },
          ],
        },
      },
      synced,
      i,
    );
    const e = folded(synced, out.log);
    const s = [...e.values()].find((x) => x.entityType === 'scheduledTransaction') as Entity;
    return { out, e, s };
  };

  it('names the target and no other side, as desktop’s does', () => {
    const { e, s } = schedule(base(), ids());
    expect(subs(e, s.entityId).map((l) => [l.targetAccountId, l.transferTransactionId])).toEqual([
      [null, null],
      ['SAV', null],
    ]);
  });

  it('is entered with desktop’s ids for the lines and their other sides', () => {
    const i = ids();
    const { e: withSchedule, s } = schedule(base(), i);
    const synced = new Map(withSchedule);
    for (const change of [{ enterSchedule: s.entityId, today: '2026-10-27' }, { enterDue: '2026-10-27' }] as Change[]) {
      const e = folded(synced, record(emptyLog(), change, synced, i).log);
      const entered = `${s.entityId}_2026-10-25_0`;
      expect(subs(e, entered).map((l) => [l.entityId, l.targetAccountId, l.transferTransactionId])).toEqual([
        [`${entered}_0`, null, null],
        [`${entered}_1`, 'SAV', `${entered}_1_T_0`],
      ]);
      const other = e.get(`${entered}_1_T_0`) as Entity;
      expect(other).toMatchObject({ accountId: 'SAV', amount: 30, accepted: true, cleared: 'Uncleared' });
      expect(other.dateEnteredFromSchedule).toBeUndefined();
      consistent(e);
    }
  });
});
