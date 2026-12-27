// The Schedules page's editor makes the schedules the phone's entry sheet makes (entry.tsx's save), and its actions are
// desktop's enter now, skip and delete.
import { describe, expect, test } from 'vitest';
import type { BudgetView } from '../../src/engine/budget/session';
import type { Change } from '../../src/engine/budget/changes';
import { blankRow } from '../../src/desktop/model/register';
import { rowOf, scheduleChange } from '../../src/desktop/model/schedules';
import { deriveEntry, draftOf, entryReducer, initialForm } from '../../src/ui/sheets/entry/entry-form';
import { desktopBudget, offlinePhone } from '../support/phone';

const ENTITIES: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true, sortableIndex: 1 },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C2', masterCategoryId: 'M1', name: 'Food', sortableIndex: 1 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', targetAccountId: 'SAV' },
  { entityType: 'payee', entityId: 'Payee/Transfer:CHK', name: 'Transfer : Checking', targetAccountId: 'CHK' },
  {
    entityType: 'scheduledTransaction',
    entityId: 'S1',
    accountId: 'CHK',
    date: '2026-12-01',
    frequency: 'Monthly',
    amount: -1200,
    payeeId: 'P1',
    categoryId: 'C1',
    memo: 'rent',
  },
];

const phone = () => offlinePhone(desktopBudget(ENTITIES));
const shown = (v: BudgetView) =>
  v.scheduled
    .map((s) =>
      [
        s.accountId,
        s.date,
        s.frequency,
        s.amount,
        s.payee,
        s.categoryId ?? '',
        s.memo ?? '',
        s.transferAccountId ?? '',
        JSON.stringify(s.lines?.map((l) => [l.categoryId, l.amount, l.memo]) ?? null),
      ].join('|'),
    )
    .sort();
type Steps = Parameters<typeof entryReducer>[1][];

/** What entry.tsx's save sends for a schedule: the draft's fields, cleared and reconciled aside, and how often. */
function phoneSchedule(v: BudgetView, id: string | null, steps: Steps, frequency: string): Change {
  const original = id ? v.scheduled.find((s) => s.id === id) : null;
  const form = steps.reduce(
    entryReducer,
    initialForm(original ?? null, 'CHK', v.today, original ? undefined : '2026-12-15'),
  );
  const { cleared: _, reconciled: __, ...fields } = draftOf(form, deriveEntry(form, v));
  return original
    ? ({ editSchedule: original.id, set: { ...fields, frequency } } as Change)
    : ({ addSchedule: { ...fields, frequency } } as Change);
}

async function same(desktop: (v: BudgetView) => Change | null | undefined, phoneSide: (v: BudgetView) => Change) {
  const [a, b] = [await phone(), await phone()];
  const c = desktop(a.budget.view());
  expect(c).toBeTruthy();
  const ours = shown(a.change(c as Change));
  expect(ours).toEqual(shown(b.change(phoneSide(b.budget.view()))));
  expect(ours).not.toEqual(shown((await phone()).budget.view()));
}

describe('the schedule editor saves what the phone saves', () => {
  test('a new monthly schedule', () =>
    same(
      (v) =>
        scheduleChange(
          {
            ...blankRow('CHK', '2026-12-15'),
            payee: { payee: { id: null, name: 'Gym' } },
            categoryId: 'C2',
            outflow: '40',
            memo: 'dues',
          },
          'Monthly',
          v,
        )?.change,
      (v) =>
        phoneSchedule(
          v,
          null,
          [
            { type: 'amount', text: '40' },
            {
              type: 'pickPayee',
              payee: { id: null, name: 'Gym' },
              lists: v,
              autofill: { category: false, memo: false, amount: false },
              fresh: true,
            },
            { type: 'pickCategory', categoryId: 'C2', income: false },
            { type: 'memo', memo: 'dues' },
          ],
          'Monthly',
        ),
    ));

  test('a transfer every other week', () =>
    same(
      (v) =>
        scheduleChange(
          { ...blankRow('CHK', '2026-12-15'), payee: { transferTo: 'SAV' }, outflow: '100' },
          'EveryOtherWeek',
          v,
        )?.change,
      (v) =>
        phoneSchedule(
          v,
          null,
          [
            { type: 'kind', kind: 'transfer' },
            { type: 'pickAccount', accountId: 'SAV', target: true },
            { type: 'amount', text: '100' },
          ],
          'EveryOtherWeek',
        ),
    ));

  test('an edit: the amount and how often', () =>
    same(
      (v) => {
        const s = v.scheduled[0];
        return scheduleChange({ ...rowOf(s, v.currency), outflow: '1250' }, 'Yearly', v, s)?.change;
      },
      (v) => phoneSchedule(v, 'S1', [{ type: 'amount', text: '1250' }], 'Yearly'),
    ));

  test('opened and saved unchanged, it changes nothing', async () => {
    const p = await phone();
    const v = p.budget.view();
    const s = v.scheduled[0];
    const c = scheduleChange(rowOf(s, v.currency), s.frequency, v, s);
    expect(shown(p.change(c?.change as Change))).toEqual(shown(v));
  });

  test('without a category it asks first; without an amount it is not saved', async () => {
    const v = (await phone()).budget.view();
    expect(scheduleChange({ ...blankRow('CHK', '2026-12-15'), outflow: '5' }, 'Weekly', v)?.uncategorized).toBe(true);
    expect(scheduleChange({ ...blankRow('CHK', '2026-12-15'), outflow: 'x' }, 'Weekly', v)).toBeNull();
  });
});
