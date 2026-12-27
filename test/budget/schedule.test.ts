// Scheduled transactions as desktop makes, enters and counts them (src/engine/core/schedule.ts,
// src/engine/budget/changes/scheduling.ts and schedules.ts). The dates are checked against desktop itself
// when the goldens are made; these pin the cases that matter and the entities the phone writes, which follow what
// desktop's oracle saved for the same schedules.
import { describe, expect, it } from 'vitest';
import {
  enteredId,
  nextOccurrence,
  occurrencesInRange,
  previousOccurrence,
  startDayOf,
  upcoming,
} from '../../src/engine/core/schedule';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { cellSuggestions, fromNumbers } from '../../src/engine/budget/plan/quick-budget';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { scheduledNet, scheduledOutflows } from '../../src/engine/budget/changes/schedules';
import { readBudget } from '../../src/engine/budget/view/view';
import { computeBudget } from '../../src/engine/core/math';
import type { Entity } from '../../src/engine/sync';

describe('occurrence dates', () => {
  it('keeps a month end where the next month has it, else takes its last day, and never comes back', () => {
    expect(upcoming({ date: '2026-01-31', frequency: 'Monthly', startDay: 0 }, 4)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-28',
      '2026-04-28',
    ]);
    expect(nextOccurrence('Yearly', '2028-02-29', 0)).toBe('2029-03-01');
    expect(nextOccurrence('EveryOtherWeek', '2026-12-25', 0)).toBe('2027-01-08');
  });

  it('runs a twice-a-month schedule from its start day, and ends February on its last day', () => {
    expect(startDayOf('TwiceAMonth', '2026-12-31')).toBe(16);
    expect(upcoming({ date: '2026-02-14', frequency: 'TwiceAMonth', startDay: 14 }, 4)).toEqual([
      '2026-02-14',
      '2026-02-28',
      '2026-03-14',
      '2026-03-29',
    ]);
    // Before a January date it is always the last of December, as desktop has it.
    expect(previousOccurrence('TwiceAMonth', '2026-01-15', 15)).toBe('2025-12-31');
  });

  it('counts the times a schedule falls in a month, back from its next date too, as desktop does', () => {
    const r = { date: '2026-11-15', frequency: 'Weekly', startDay: 0 } as const;
    // 1, 8, 15, 22 and 29 November: desktop walks back from the next date to the month's start.
    expect(occurrencesInRange(r, '2026-11-01', '2026-11-30')).toBe(5);
    expect(occurrencesInRange(r, '2026-12-01', '2026-12-31')).toBe(4);
    expect(occurrencesInRange(r, '2026-10-01', '2026-10-31')).toBe(0);
    expect(occurrencesInRange({ date: '2026-11-15', frequency: 'Once', startDay: 0 }, '2026-11-01', '2026-11-30')).toBe(
      1,
    );
  });

  it('names an entered occurrence <schedule>_<date>_<n>, n the first free', () => {
    expect(enteredId('S', '2026-01-15', (id) => id === 'S_2026-01-15_0')).toBe('S_2026-01-15_1');
  });
});

const HIDDEN = 'MasterCategory/__Hidden__';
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
        entityType: 'masterCategory',
        entityId: HIDDEN,
        name: 'Hidden Categories',
        type: 'OUTFLOW',
        sortableIndex: -1073741824,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1879048191 },
      {
        entityType: 'category',
        entityId: 'RENT',
        name: 'Rent',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 2,
      },
      { entityType: 'payee', entityId: 'LANDLORD', name: 'Landlord', enabled: true },
      // What desktop's register saved for a monthly schedule (the oracle's addSchedule), due since January 2025.
      {
        entityType: 'scheduledTransaction',
        entityId: 'DUE',
        accountId: 'ACC',
        date: '2025-01-15',
        frequency: 'Monthly',
        twiceAMonthStartDay: 0,
        amount: -7,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'scheduledTransaction',
        entityId: 'ONCE',
        accountId: 'ACC',
        date: '2026-10-20',
        frequency: 'Once',
        twiceAMonthStartDay: 0,
        amount: -50,
        payeeId: 'LANDLORD',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'scheduledTransaction',
        entityId: 'LATER',
        accountId: 'ACC',
        date: '2026-11-03',
        frequency: 'Weekly',
        twiceAMonthStartDay: 0,
        amount: -20,
        payeeId: 'LANDLORD',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const TODAY = '2026-10-26';

describe('entering the due scheduled transactions, as desktop does when it opens a budget', () => {
  it('enters every due occurrence under desktop’s id, not yet accepted, and moves the schedule on', () => {
    const synced = base();
    const out = record(emptyLog(), { enterDue: TODAY }, synced, ids());
    expect(out.done).toBe('scheduled-entered-due');
    const e = fold(synced, out.log).entities;
    const entered = [...e.values()].filter((x) => String(x.entityId).startsWith('DUE_'));
    // January 2025 to October 2026, as desktop entered them for the same schedule.
    expect(entered.map((x) => x.entityId)).toHaveLength(22);
    expect(e.get('DUE_2026-10-15_0')).toMatchObject({
      entityType: 'transaction',
      accountId: 'ACC',
      date: '2026-10-15',
      amount: -7,
      payeeId: 'LANDLORD',
      categoryId: 'RENT',
      cleared: 'Uncleared',
      accepted: false,
      dateEnteredFromSchedule: TODAY,
      memo: null,
      flag: null,
    });
    expect(e.get('DUE')?.date).toBe('2026-11-15');
    // Only the date changes, and the start day is kept, as desktop keeps it.
    expect(out.log.acts[0].facts.filter((f) => f.key === 'DUE').map((f) => [f.field, f.after])).toEqual([
      ['recurrence', { date: '2026-11-15', frequency: 'Monthly', startDay: 0 }],
    ]);
    // A schedule that happens once is entered, then removed.
    expect(e.get('ONCE_2026-10-20_0')).toMatchObject({ amount: -50, accepted: false });
    expect(e.get('ONCE')?.isTombstone).toBe(true);
    expect(e.get('LATER')?.date).toBe('2026-11-03');
    // Nothing is left due, and it has no place in Recent Moves.
    expect(record(out.log, { enterDue: TODAY }, synced, ids()).done).toBe(null);
    expect(out.log.acts[0].label).toBe('');
  });

  it('enters a cash account’s occurrence cleared on nYNAB’s rules, as YNAB does, and uncleared on YNAB4’s', () => {
    const synced = base();
    synced.set('WALLET', {
      entityType: 'account',
      entityId: 'WALLET',
      accountName: 'Wallet',
      accountType: 'Cash',
      onBudget: true,
      sortableIndex: 3,
    } as Entity);
    synced.set('CASH', {
      entityType: 'scheduledTransaction',
      entityId: 'CASH',
      accountId: 'WALLET',
      date: '2026-10-25',
      frequency: 'Once',
      twiceAMonthStartDay: 0,
      amount: -25,
      payeeId: 'LANDLORD',
      categoryId: 'FOOD',
      cleared: 'Uncleared',
      accepted: true,
    } as Entity);
    const nynab = fold(synced, record(emptyLog(), { enterDue: TODAY, clearCash: true }, synced, ids()).log).entities;
    expect(nynab.get('CASH_2026-10-25_0')?.cleared).toBe('Cleared');
    // A bank account's stays uncleared either way, as YNAB enters it.
    expect(nynab.get('DUE_2026-10-15_0')?.cleared).toBe('Uncleared');
    const ynab4 = fold(synced, record(emptyLog(), { enterDue: TODAY }, synced, ids()).log).entities;
    expect(ynab4.get('CASH_2026-10-25_0')?.cleared).toBe('Uncleared');
  });

  it('passes over an occurrence another device entered, whose move of the schedule was lost', () => {
    const synced = base();
    synced.set('DUE_2025-01-15_0', {
      entityType: 'transaction',
      entityId: 'DUE_2025-01-15_0',
      accountId: 'ACC',
      date: '2025-01-15',
      amount: -7,
      accepted: false,
    });
    const out = record(emptyLog(), { enterDue: TODAY }, synced, ids());
    // Desktop's rule would enter it again as _1; the phone moves the schedule on past it instead.
    const e = fold(synced, out.log).entities;
    expect(e.has('DUE_2025-01-15_1')).toBe(false);
    expect(e.has('DUE_2025-02-15_0')).toBe(true);
    expect(e.get('DUE')?.date).toBe('2026-11-15');
  });

  it('marks an occurrence desktop entered again as _1 as likely entered twice', () => {
    const synced = base();
    const entered = (id: string, extra: Partial<Entity> = {}) =>
      synced.set(id, {
        entityType: 'transaction',
        entityId: id,
        accountId: 'ACC',
        date: '2026-10-15',
        amount: -7,
        accepted: false,
        dateEnteredFromSchedule: TODAY,
        ...extra,
      } as Entity);
    entered('DUE_2026-10-15_0');
    entered('DUE_2026-10-15_1');
    // Deleted first: the second is the only one, as when the person deleted the first and desktop entered it again.
    entered('LATER_2026-10-15_0', { isTombstone: true });
    entered('LATER_2026-10-15_1');
    const rows = readBudget(synced, emptyLog(), {}, '2026-10').accounts.find((a) => a.id === 'ACC')!.transactions;
    const twice = (id: string) => rows.find((t) => t.id === id)?.twice ?? false;
    expect([twice('DUE_2026-10-15_0'), twice('DUE_2026-10-15_1'), twice('LATER_2026-10-15_1')]).toEqual([
      false,
      true,
      false,
    ]);
  });
});

describe('a scheduled transaction made and changed on the phone', () => {
  it('is written as desktop’s register writes one, and can be undone', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      {
        addSchedule: {
          accountId: 'ACC',
          transferAccountId: null,
          date: '2026-12-31',
          amount: -10.5,
          payee: { id: null, name: 'Gym' },
          categoryId: 'FOOD',
          memo: '',
          flag: null,
          frequency: 'TwiceAMonth',
        },
      },
      synced,
      ids(),
    );
    expect(out.done).toBe('schedule-added');
    const e = fold(synced, out.log).entities;
    const s = [...e.values()].find((x) => x.entityType === 'scheduledTransaction' && x.date === '2026-12-31')!;
    expect(s).toMatchObject({
      frequency: 'TwiceAMonth',
      twiceAMonthStartDay: 16,
      amount: -10.5,
      categoryId: 'FOOD',
      cleared: 'Uncleared',
      accepted: true,
      memo: null,
      flag: null,
      targetAccountId: null,
      subTransactions: null,
    });
    expect(e.get(String(s.payeeId))?.name).toBe('Gym');
    const back = toggle(out.log, out.entry, synced, ids())!;
    expect(fold(synced, back.log).entities.has(s.entityId)).toBe(false);
  });

  it('enters its next occurrence now, accepted, or skips it; an edit writes only what changed', () => {
    const synced = base();
    const entered = record(emptyLog(), { enterSchedule: 'LATER', today: TODAY }, synced, ids());
    expect(entered.done).toBe('schedule-entered');
    const e = fold(synced, entered.log).entities;
    expect(e.get('LATER_2026-11-03_0')).toMatchObject({ accepted: true, dateEnteredFromSchedule: TODAY, amount: -20 });
    expect(e.get('LATER')?.date).toBe('2026-11-10');
    const skipped = record(emptyLog(), { skipSchedule: 'LATER' }, synced, ids());
    expect(fold(synced, skipped.log).entities.get('LATER')?.date).toBe('2026-11-10');
    const edited = record(
      emptyLog(),
      { editSchedule: 'LATER', set: { amount: -25, date: '2026-11-03', frequency: 'Weekly' } },
      synced,
      ids(),
    );
    expect(edited.done).toBe('schedule-saved');
    expect(edited.log.acts[0].facts.map((f) => f.field)).toEqual(['amount']);
  });

  it('deleted, comes back under its own id on undo', () => {
    const synced = base();
    const out = record(emptyLog(), { removeSchedule: 'LATER' }, synced, ids());
    // As uploaded: desktop holds it deleted.
    const sent = fold(synced, out.log).entities;
    const back = toggle({ ...out.log, steps: [] }, out.entry, sent, ids())!;
    expect(fold(sent, back.log).entities.get('LATER')).toMatchObject({
      isTombstone: false,
      date: '2026-11-03',
      amount: -20,
      frequency: 'Weekly',
      payeeId: 'LANDLORD',
    });
  });
});

describe('Total scheduled outflows this month', () => {
  it('counts each occurrence in the month, a split by its lines in the category', () => {
    const synced = base();
    synced.set('SPLIT', {
      entityType: 'scheduledTransaction',
      entityId: 'SPLIT',
      accountId: 'ACC',
      date: '2026-11-01',
      frequency: 'EveryOtherWeek',
      amount: -30,
      categoryId: 'Category/__Split__',
      subTransactions: [
        { entityType: 'subTransaction', entityId: 'L1', amount: -10, categoryId: 'FOOD' },
        { entityType: 'subTransaction', entityId: 'L2', amount: -20, categoryId: 'RENT' },
      ],
    });
    const nov = scheduledOutflows(synced.values(), '2026-11', 2);
    // Weekly 20 on 3, 10, 17, 24 November and the split's 10 on 1, 15 and 29 November; Rent's 7 monthly besides its 20s.
    expect(nov.get('FOOD')).toBe(110);
    expect(nov.get('RENT')).toBe(67);
    const source = fromNumbers(computeBudget(synced.values(), 2, '2026-12'), 2, (m) =>
      scheduledOutflows(synced.values(), m, 2),
    );
    expect(cellSuggestions(source, '2026-11', 'FOOD', TODAY).find((s) => s.kind === 'scheduled')?.amount).toBe(110);
  });

  it('nets inflows against outflows for the upcoming total, signed as Activity', () => {
    const at = (id: string, amount: number, categoryId: string) =>
      [
        id,
        {
          entityType: 'scheduledTransaction',
          entityId: id,
          accountId: 'ACC',
          date: '2026-12-10',
          frequency: 'Once',
          amount,
          categoryId,
        },
      ] as const;
    const synced = new Map<string, Entity>([at('OUT', -100, 'FUN'), at('IN', 40, 'FUN'), at('ONLY_IN', 25.5, 'GIFTS')]);
    const dec = scheduledNet(synced.values(), '2026-12', 2);
    expect(dec.get('FUN')).toBe(-60);
    expect(dec.get('GIFTS')).toBe(25.5);
    // Quick Budget's scheduled outflows still count the outflow alone.
    expect(scheduledOutflows(synced.values(), '2026-12', 2).get('FUN')).toBe(100);
    expect(scheduledOutflows(synced.values(), '2026-12', 2).has('GIFTS')).toBe(false);
  });
});
