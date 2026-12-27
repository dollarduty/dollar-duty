// The desktop register's edits make the same budget as the phone's entry form making the same act: each case runs the
// act both ways on two copies of one budget and compares what the screens then show. Plus the table's own rules.
import { describe, expect, test } from 'vitest';
import type { BudgetView } from '../../src/engine/budget/session';
import { type Change, DESKTOP_AUTOFILL } from '../../src/engine/budget/changes';
import type { Transaction } from '../../src/engine/budget/model';
import { cellChange, editable, typedAmount, unsplitChange } from '../../src/engine/edit';
import {
  addChange,
  addLine,
  amountLeft,
  balanced,
  blankRow,
  distribute,
  editLine,
  type NewRow,
  payeeOptions,
  pickPayee,
  removeLine,
  rowProblem,
  rowSplit,
  type SplitDraft,
  signedAmount,
  splitChange,
  startSplit,
} from '../../src/desktop/model/register';
import { deriveEntry, draftOf, entryReducer, initialForm } from '../../src/ui/sheets/entry/entry-form';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true, sortableIndex: 1 },
  { entityType: 'account', entityId: 'INV', accountName: 'Brokerage', onBudget: false, sortableIndex: 2 },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C2', masterCategoryId: 'M1', name: 'Food', sortableIndex: 1 },
  {
    entityType: 'payee',
    entityId: 'P1',
    name: 'Shop',
    autoFillCategoryId: 'C2',
    autoFillMemo: 'weekly',
    autoFillAmount: -25,
  },
  { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', targetAccountId: 'SAV' },
  { entityType: 'payee', entityId: 'Payee/Transfer:CHK', name: 'Transfer : Checking', targetAccountId: 'CHK' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -10,
    payeeId: 'P1',
    categoryId: 'C1',
    memo: 'a',
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: -20,
    payeeId: 'P1',
    categoryId: 'C2',
    memo: null,
    cleared: 'Reconciled',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'TR',
    accountId: 'CHK',
    date: '2026-10-03',
    amount: -50,
    payeeId: 'Payee/Transfer:SAV',
    categoryId: null,
    memo: 'save',
    cleared: 'Uncleared',
    accepted: true,
    targetAccountId: 'SAV',
    transferTransactionId: 'TR_T_0',
  },
  {
    entityType: 'transaction',
    entityId: 'TS',
    accountId: 'CHK',
    date: '2026-10-04',
    amount: -30,
    payeeId: 'P1',
    categoryId: 'Category/__Split__',
    memo: null,
    cleared: 'Uncleared',
    accepted: true,
    subTransactions: [
      { entityType: 'subTransaction', entityId: 'S1', amount: -10, categoryId: 'C1' },
      { entityType: 'subTransaction', entityId: 'S2', amount: -20, categoryId: 'C2' },
    ],
  },
  {
    entityType: 'transaction',
    entityId: 'TR_T_0',
    accountId: 'SAV',
    date: '2026-10-03',
    amount: 50,
    payeeId: 'Payee/Transfer:CHK',
    categoryId: null,
    memo: 'save',
    cleared: 'Uncleared',
    accepted: true,
    targetAccountId: 'CHK',
    transferTransactionId: 'TR',
  },
];

/** What the screens show, ids aside (an added transaction gets a new one each time). */
const shown = (v: BudgetView) => ({
  rows: v.accounts
    .flatMap((a) =>
      a.transactions.map((t) =>
        [
          t.accountId,
          t.date,
          t.amount,
          t.payee,
          t.categoryId ?? '',
          t.memo ?? '',
          t.cleared,
          t.transferAccountId ?? '',
          t.flag ?? '',
          JSON.stringify(t.lines?.map((l) => [l.categoryId, l.amount, l.memo]) ?? null),
        ].join('|'),
      ),
    )
    .sort(),
  balances: v.accounts.map((a) => [a.id, a.balance]),
  months: v.months.map((m) => [m.month, m.availableToBudget, JSON.stringify(m.categories)]),
});

const phone = () => offlinePhone(desktopBudget(ENTITIES));
const row = (v: BudgetView, id: string): Transaction => {
  const t = v.accounts.flatMap((a) => a.transactions).find((x) => x.id === id);
  if (!t) throw new Error(`no ${id}`);
  return t;
};

/** The change the phone's entry sheet makes for `id` after `steps`, as entry.tsx's save does. */
function phoneEdit(v: BudgetView, id: string, steps: Parameters<typeof entryReducer>[1][]): Change {
  const t = row(v, id);
  const form = steps.reduce(entryReducer, initialForm(t, v.newTransactionAccount, v.today));
  return { edit: t.id, set: draftOf(form, deriveEntry(form, v)) };
}

async function same(desktop: (v: BudgetView) => Change | null | 'confirm', phoneSide: (v: BudgetView) => Change) {
  const a = await phone();
  const b = await phone();
  const c = desktop(a.budget.view());
  expect(c).not.toBeNull();
  expect(c).not.toBe('confirm');
  const ours = a.change(c as Change);
  const theirs = b.change(phoneSide(b.budget.view()));
  expect(shown(ours)).toEqual(shown(theirs));
  expect(shown(ours)).not.toEqual(shown((await phone()).budget.view()));
}

describe('a cell edited in place changes the budget as the phone does', () => {
  test('outflow amount', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { amount: -12.5 }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'amount', text: '12.5' }]),
    ));
  test('a transfer seen from the side money reaches', () =>
    same(
      (v) => cellChange(row(v, 'TR_T_0'), { amount: 80 }, v),
      (v) => phoneEdit(v, 'TR_T_0', [{ type: 'amount', text: '80' }]),
    ));
  test('a transfer seen from the side money leaves', () =>
    same(
      (v) => cellChange(row(v, 'TR'), { amount: -70 }, v),
      (v) => phoneEdit(v, 'TR', [{ type: 'amount', text: '70' }]),
    ));
  test('outflow to inflow', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { amount: 10 }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'kind', kind: 'in' }]),
    ));
  test('category', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { categoryId: 'C2' }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'pickCategory', categoryId: 'C2', income: false }]),
    ));
  test('date', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { date: '2026-09-30' }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'date', date: '2026-09-30' }]),
    ));
  test('memo', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { memo: 'rent, late' }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'memo', memo: 'rent, late' }]),
    ));
  test('new payee', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { payee: { id: null, name: 'Landlord' } }, v),
      (v) =>
        phoneEdit(v, 'T1', [
          {
            type: 'pickPayee',
            payee: { id: null, name: 'Landlord' },
            lists: v,
            autofill: DESKTOP_AUTOFILL,
            fresh: false,
          },
        ]),
    ));
  test('flag', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { flag: 'Purple' }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'flag', flag: 'Purple' }]),
    ));
  test('cleared', () =>
    same(
      (v) => cellChange(row(v, 'T1'), { cleared: true }, v),
      (v) => phoneEdit(v, 'T1', [{ type: 'cleared', cleared: true }]),
    ));
});

describe('the new-transaction row adds what the phone adds', () => {
  const phoneAdd = (v: BudgetView, steps: Parameters<typeof entryReducer>[1][]): Change => {
    const form = steps.reduce(entryReducer, initialForm(null, 'CHK', v.today, '2026-10-05'));
    return { add: draftOf(form, deriveEntry(form, v)) };
  };

  test('a payee fills in its usual category', () =>
    same(
      (v) => {
        let r = { ...blankRow('CHK', '2026-10-05'), outflow: '30' };
        r = pickPayee(r, { payee: { id: 'P1', name: 'Shop' } }, v, DESKTOP_AUTOFILL);
        expect(r.categoryId).toBe('C2');
        return addChange(r, v)?.change ?? null;
      },
      (v) =>
        phoneAdd(v, [
          { type: 'amount', text: '30' },
          { type: 'pickPayee', payee: { id: 'P1', name: 'Shop' }, lists: v, autofill: DESKTOP_AUTOFILL, fresh: true },
        ]),
    ));

  test('a transfer between budget accounts drops the category', () =>
    same(
      (v) =>
        addChange(
          { ...blankRow('CHK', '2026-10-05'), payee: { transferTo: 'SAV' }, categoryId: 'C1', outflow: '100' },
          v,
        )?.change ?? null,
      (v) =>
        phoneAdd(v, [
          { type: 'kind', kind: 'transfer' },
          { type: 'pickAccount', accountId: 'SAV', target: true },
          { type: 'amount', text: '100' },
        ]),
    ));

  test('a transfer out of the budget keeps its category', () =>
    same(
      (v) =>
        addChange(
          { ...blankRow('CHK', '2026-10-05'), payee: { transferTo: 'INV' }, categoryId: 'C1', outflow: '100' },
          v,
        )?.change ?? null,
      (v) =>
        phoneAdd(v, [
          { type: 'kind', kind: 'transfer' },
          { type: 'pickAccount', accountId: 'INV', target: true },
          { type: 'pickCategory', categoryId: 'C1', income: false },
          { type: 'amount', text: '100' },
        ]),
    ));

  test('a split, its lines adding up to the amount typed', () =>
    same(
      (v) => {
        let r = {
          ...blankRow('CHK', '2026-10-05'),
          payee: { payee: { id: 'P1', name: 'Shop' } },
          outflow: '30',
          lines: [
            { id: null, categoryId: 'C1', amount: -10, memo: 'a' },
            { id: null, categoryId: 'C2', amount: 0, memo: '' },
          ],
        } as NewRow;
        expect(rowProblem(r, v)).toBe('The lines don’t add up to the amount.');
        expect(addChange(r, v)).toBeNull();
        const d = distribute(rowSplit(r, v.currency) as SplitDraft, v.currency);
        r = { ...r, lines: d.lines };
        expect(addChange(r, v)?.uncategorized).toBe(false);
        return addChange(r, v)?.change ?? null;
      },
      (v) =>
        phoneAdd(v, [
          { type: 'amount', text: '30' },
          {
            type: 'pickPayee',
            payee: { id: 'P1', name: 'Shop' },
            lists: v,
            autofill: { ...DESKTOP_AUTOFILL, category: false },
            fresh: true,
          },
          { type: 'split' },
          { type: 'editLineCategory', index: 0 },
          { type: 'pickLineCategory', categoryId: 'C1', income: false },
          { type: 'line', index: 0, set: { amountText: '10', memo: 'a' } },
          { type: 'editLineCategory', index: 1 },
          { type: 'pickLineCategory', categoryId: 'C2', income: false },
        ]),
    ));

  test('a transfer is not split', async () => {
    const v = (await phone()).budget.view();
    const r: NewRow = {
      ...blankRow('CHK', '2026-10-05'),
      payee: { transferTo: 'INV' },
      outflow: '10',
      lines: [{ id: null, categoryId: 'C1', amount: -10, memo: '' }],
    };
    expect(rowProblem(r, v)).toBe('A transfer can’t be split.');
  });

  test('an inflow typed as a sum', () =>
    same(
      (v) =>
        addChange(
          {
            ...blankRow('CHK', '2026-10-05'),
            payee: { payee: { id: null, name: 'Employer' } },
            categoryId: 'Category/__ImmediateIncome__',
            inflow: '1000+250.5',
          },
          v,
        )?.change ?? null,
      (v) =>
        phoneAdd(v, [
          { type: 'kind', kind: 'in' },
          { type: 'amount', text: '1250.5' },
          {
            type: 'pickPayee',
            payee: { id: null, name: 'Employer' },
            lists: v,
            autofill: DESKTOP_AUTOFILL,
            fresh: true,
          },
          { type: 'pickCategory', categoryId: 'Category/__ImmediateIncome__', income: true },
        ]),
    ));
});

describe('a split edited in the table makes the budget the phone makes', () => {
  const sure = (c: ReturnType<typeof splitChange>) => (c === 'confirm' ? null : c);

  test('splitting a plain transaction in two', () =>
    same(
      (v) => {
        const t = row(v, 'T1');
        let d = startSplit(t);
        expect(d.lines).toEqual([{ id: null, categoryId: 'C1', amount: 0, memo: '' }]);
        d = editLine(d, 0, { amount: -4 });
        expect(splitChange(t, d, v)).toBeNull();
        d = editLine(addLine(d), 1, { categoryId: 'C2', memo: 'lunch' });
        d = distribute(d, v.currency);
        expect(d.lines[1].amount).toBe(-6);
        return sure(splitChange(t, d, v));
      },
      (v) =>
        phoneEdit(v, 'T1', [
          { type: 'split' },
          { type: 'line', index: 0, set: { amountText: '4' } },
          { type: 'editLineCategory', index: 1 },
          { type: 'pickLineCategory', categoryId: 'C2', income: false },
          { type: 'line', index: 1, set: { memo: 'lunch' } },
        ]),
    ));

  test("a line's amount, with the split's amount following", () =>
    same(
      (v) => {
        const t = row(v, 'TS');
        const d = { ...editLine(startSplit(t), 1, { amount: -25 }), total: -35 };
        return sure(splitChange(t, d, v));
      },
      (v) =>
        phoneEdit(v, 'TS', [
          { type: 'amount', text: '35' },
          { type: 'line', index: 1, set: { amountText: '25' } },
        ]),
    ));

  test("a line's category, and a line removed", () =>
    same(
      (v) => {
        const t = row(v, 'TS');
        const d = { ...removeLine(editLine(startSplit(t), 0, { categoryId: 'C2' }), 1), total: -10 };
        return sure(splitChange(t, d, v));
      },
      (v) =>
        phoneEdit(v, 'TS', [
          { type: 'amount', text: '10' },
          { type: 'editLineCategory', index: 0 },
          { type: 'pickLineCategory', categoryId: 'C2', income: false },
          { type: 'removeLine', index: 1 },
        ]),
    ));

  test('a category for a split makes it plain again', () =>
    same(
      (v) => unsplitChange(row(v, 'TS'), 'C1', v),
      (v) => phoneEdit(v, 'TS', [{ type: 'unsplit' }, { type: 'pickCategory', categoryId: 'C1', income: false }]),
    ));

  test('lines that do not add up are held, not saved; Distribute shares what is left as Actual does', async () => {
    const v = (await phone()).budget.view();
    const t = row(v, 'TS');
    let d = startSplit(t);
    expect(splitChange(t, d, v)).toBeNull();
    d = addLine(addLine(editLine(d, 1, { amount: -9.99 })));
    expect(amountLeft(d, v.currency)).toBe(-10.01);
    expect(balanced(d, v.currency)).toBe(false);
    expect(splitChange(t, d, v)).toBeNull();
    d = distribute(d, v.currency);
    expect(d.lines.map((l) => l.amount)).toEqual([-10, -9.99, -5, -5.01]);
    expect(balanced(d, v.currency)).toBe(true);
  });

  test('a transfer is never split', async () => {
    const v = (await phone()).budget.view();
    const t = row(v, 'TR');
    expect(
      splitChange(t, { total: t.amount, lines: [{ id: null, categoryId: 'C1', amount: t.amount, memo: '' }] }, v),
    ).toBeNull();
  });
});

describe("the table's rules", () => {
  test('a reconciled transaction asks before its amount or date changes, not its memo', async () => {
    const v = (await phone()).budget.view();
    const t = row(v, 'T2');
    expect(t.reconciled).toBe(true);
    expect(cellChange(t, { amount: -21 }, v)).toBe('confirm');
    expect(cellChange(t, { date: '2026-10-09' }, v)).toBe('confirm');
    expect(cellChange(t, { amount: -21 }, v, true)).toEqual({ edit: 'T2', set: { amount: -21 } });
    expect(cellChange(t, { memo: 'x' }, v)).toEqual({ edit: 'T2', set: { memo: 'x' } });
    expect(editable(t, v).cleared).toBe(false);
  });

  test('a transfer keeps its payee, and one between budget accounts has no category', async () => {
    const v = (await phone()).budget.view();
    const t = row(v, 'TR');
    expect(editable(t, v)).toMatchObject({ payee: false, category: false, amount: true });
    expect(cellChange(t, { payee: { id: 'P1', name: 'Shop' } }, v)).toBeNull();
  });

  test('nothing changes when the value is the same', async () => {
    const v = (await phone()).budget.view();
    const t = row(v, 'T1');
    expect(cellChange(t, { amount: -10 }, v)).toBeNull();
    expect(cellChange(t, { memo: ' a ' }, v)).toBeNull();
    expect(cellChange(t, { categoryId: 'C1' }, v)).toBeNull();
    expect(cellChange(t, { date: '2026-02-30' }, v)).toBeNull();
    expect(cellChange(t, { categoryId: 'nope' }, v)).toBeNull();
  });

  test('amounts typed as sums; the other column empties', async () => {
    const { currency } = (await phone()).budget.view();
    expect(typedAmount('1,200.50', currency)).toBe(1200.5);
    expect(typedAmount('40+5', currency)).toBe(45);
    expect(typedAmount('12*3', currency)).toBe(36);
    expect(typedAmount('-5', currency)).toBeNull();
    expect(typedAmount('abc', currency)).toBeNull();
    expect(signedAmount('outflow', '12', currency)).toBe(-12);
    expect(signedAmount('inflow', '', currency)).toBe(0);
  });

  test('the payee list offers the other accounts as transfers, a new name first', async () => {
    const v = (await phone()).budget.view();
    const kinds = payeeOptions('sa', v, 'CHK', true).map((o) =>
      o.kind === 'payee' ? o.payee.name : o.kind === 'transfer' ? `→${o.account.name}` : `+${o.name}`,
    );
    expect(kinds).toEqual(['+sa', '→Savings']);
    expect(payeeOptions('', v, 'CHK', false).map((o) => o.kind)).toEqual(['payee']);
  });

  test('a row without an amount or a real day is not added', async () => {
    const v = (await phone()).budget.view();
    expect(addChange(blankRow('CHK', '2026-10-05'), v)?.uncategorized).toBe(true);
    expect(addChange({ ...blankRow('CHK', '2026-10-05'), outflow: 'x' }, v)).toBeNull();
    expect(addChange({ ...blankRow('CHK', '2026-13-01'), outflow: '1' }, v)).toBeNull();
    expect(addChange({ ...blankRow('CHK', '2026-10-05'), payee: { transferTo: 'CHK' }, outflow: '1' }, v)).toBeNull();
  });
});
