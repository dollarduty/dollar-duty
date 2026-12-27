// The check number: entered with a transaction and edited after, as desktop's Check column does. It is
// one side's own (desktop never copies it to the other side of a transfer), and one that reads as a number above 0
// becomes its account's lastEnteredCheckNumber (Account.handleOwnTransactionsChanged), which the next is one after.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Draft } from '../../src/engine/budget/model/values';
import { cellChange, saveSchedule, stepCheckNumber } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const base = (lastCheck = -1): Map<string, Entity> =>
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
        lastEnteredCheckNumber: lastCheck,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Savings',
        accountType: 'Savings',
        onBudget: true,
        sortableIndex: 2,
        lastEnteredCheckNumber: -1,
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
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:ACC', name: 'Transfer : Bank', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'OLD',
        accountId: 'ACC',
        date: '2026-09-01',
        amount: -5,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Cleared',
        accepted: true,
        checkNumber: '1040',
      },
      {
        entityType: 'transaction',
        entityId: 'NEW',
        accountId: 'ACC',
        date: '2026-10-01',
        amount: -6,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: false,
        dateEnteredFromSchedule: '2026-10-01',
        checkNumber: 'ATM',
      },
      {
        entityType: 'transaction',
        entityId: 'T',
        accountId: 'ACC',
        date: '2026-10-04',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
        targetAccountId: 'SAV',
        transferTransactionId: 'T2',
      },
      {
        entityType: 'transaction',
        entityId: 'T2',
        accountId: 'SAV',
        date: '2026-10-04',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
        targetAccountId: 'ACC',
        transferTransactionId: 'T',
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const draft = (d: Partial<Draft> = {}): Draft => ({
  accountId: 'ACC',
  transferAccountId: null,
  date: '2026-10-10',
  amount: -12,
  payee: { id: 'SHOP', name: 'Shop' },
  categoryId: 'FOOD',
  memo: '',
  cleared: false,
  flag: null,
  ...d,
});
const added = (e: Map<string, Entity>, date: string) =>
  [...e.values()].filter((x) => x.entityType === 'transaction' && x.date === date);

describe('a check number entered with a transaction', () => {
  it('is written trimmed, and becomes the account’s last when it reads as a number', () => {
    const synced = base();
    const out = record(emptyLog(), { add: draft({ checkNumber: ' 1041 ' }) }, synced, ids());
    const e = fold(synced, out.log).entities;
    expect(added(e, '2026-10-10').map((t) => t.checkNumber)).toEqual(['1041']);
    expect(e.get('ACC')?.lastEnteredCheckNumber).toBe(1041);
  });

  it('is none when blank, and leaves the account’s last alone when it isn’t a number above 0', () => {
    const synced = base(7);
    for (const checkNumber of [undefined, '', '  ', 'ATM', '0', '-3']) {
      const e = fold(synced, record(emptyLog(), { add: draft({ checkNumber }) }, synced, ids()).log).entities;
      expect(added(e, '2026-10-10')[0].checkNumber).toBe(checkNumber?.trim() ? checkNumber.trim() : null);
      expect(e.get('ACC')?.lastEnteredCheckNumber).toBe(7);
    }
  });

  it('goes on its own side of a transfer only', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      { add: draft({ transferAccountId: 'SAV', payee: null, categoryId: null, checkNumber: '1050' }) },
      synced,
      ids(),
    );
    const sides = added(fold(synced, out.log).entities, '2026-10-10');
    expect(sides.map((t) => [t.accountId, t.checkNumber]).sort()).toEqual([
      ['ACC', '1050'],
      ['SAV', null],
    ]);
    const e = fold(synced, out.log).entities;
    expect([e.get('ACC')?.lastEnteredCheckNumber, e.get('SAV')?.lastEnteredCheckNumber]).toEqual([1050, -1]);
  });
});

describe('a check number edited', () => {
  it('is one change, approving the transaction as any edit does, undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { edit: 'NEW', set: { checkNumber: '1042' } }, synced, ids());
    expect(out.done).toBe('changes-saved');
    expect(out.log.acts).toHaveLength(1);
    expect(out.log.acts[0].facts.map((f) => f.field)).toEqual(['checkNumber', 'accepted']);
    const e = fold(synced, out.log).entities;
    expect([e.get('NEW')?.checkNumber, e.get('NEW')?.accepted, e.get('ACC')?.lastEnteredCheckNumber]).toEqual([
      '1042',
      true,
      1042,
    ]);
    const back = toggle(out.log, out.entry, synced, ids());
    expect(back?.refused).toBeUndefined();
    expect(fold(synced, back!.log).entities.get('NEW')?.checkNumber).toBe('ATM');
  });

  it('is cleared to none, and nothing is written when it is the same', () => {
    const synced = base();
    const e = fold(synced, record(emptyLog(), { edit: 'OLD', set: { checkNumber: '  ' } }, synced, ids()).log).entities;
    expect(e.get('OLD')?.checkNumber).toBe(null);
    expect(record(emptyLog(), { edit: 'OLD', set: { checkNumber: ' 1040' } }, synced, ids()).done).toBe(null);
  });

  it('is one side’s of a transfer: the other side keeps its own', () => {
    const synced = base();
    const e = fold(synced, record(emptyLog(), { edit: 'T', set: { checkNumber: '1043' } }, synced, ids()).log).entities;
    expect([e.get('T')?.checkNumber, e.get('T2')?.checkNumber ?? null]).toEqual(['1043', null]);
  });

  it('follows a transaction moved to another account: that account’s last becomes it', () => {
    const synced = base();
    const e = fold(synced, record(emptyLog(), { moveTo: 'SAV', ids: ['OLD'] }, synced, ids()).log).entities;
    expect(e.get('SAV')?.lastEnteredCheckNumber).toBe(1040);
  });
});

describe('the check number shown and the next one', () => {
  const accountOf = (synced: Map<string, Entity>, id: string) =>
    readBudget(synced, emptyLog(), {}, '2026-10').accounts.find((a) => a.id === id)!;

  it('shows each transaction’s check number', () => {
    const rows = accountOf(base(), 'ACC').transactions;
    expect(Object.fromEntries(rows.map((t) => [t.id, t.checkNumber]))).toEqual({
      OLD: '1040',
      NEW: 'ATM',
      T: undefined,
    });
  });

  it('is one after the account’s last entered, else after its newest that is a number, else 1', () => {
    expect(accountOf(base(1099), 'ACC').nextCheckNumber).toBe(1100);
    expect(accountOf(base(0), 'ACC').nextCheckNumber).toBe(1);
    // -1: an account desktop has not noted one for. NEW's "ATM" is newer but not a number.
    expect(accountOf(base(), 'ACC').nextCheckNumber).toBe(1041);
    expect(accountOf(base(), 'SAV').nextCheckNumber).toBe(1);
  });

  it('steps as desktop’s CheckNumberField: up, down never below 1, empty takes the next, text stays', () => {
    expect(stepCheckNumber('1040', 'up', 9)).toBe('1041');
    expect(stepCheckNumber('-4', 'up', 9)).toBe('1');
    expect(stepCheckNumber('1040', 'down', 9)).toBe('1039');
    expect(stepCheckNumber('1', 'down', 9)).toBe('1');
    expect(stepCheckNumber('', 'down', 9)).toBe('9');
    expect(stepCheckNumber('1040', 'next', 9)).toBe('9');
    expect(stepCheckNumber('ATM', 'up', 9)).toBe('ATM');
  });
});

describe('the views’ edits', () => {
  it('a register cell changes the check number only when it differs', () => {
    const synced = base();
    const lists = readBudget(synced, emptyLog(), {}, '2026-10');
    const t = lists.accounts[0].transactions.find((r) => r.id === 'OLD')!;
    expect(cellChange(t, { checkNumber: '1040 ' }, lists)).toBe(null);
    expect(cellChange(t, { checkNumber: ' 1044' }, lists)).toEqual({ edit: 'OLD', set: { checkNumber: '1044' } });
    expect(cellChange(t, { checkNumber: '' }, lists)).toEqual({ edit: 'OLD', set: { checkNumber: '' } });
  });

  it('a scheduled transaction takes no check number', () => {
    const c = saveSchedule(draft({ checkNumber: '1045' }), 'Monthly');
    expect('addSchedule' in c && 'checkNumber' in c.addSchedule).toBe(false);
  });
});
