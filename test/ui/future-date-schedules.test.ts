// @vitest-environment happy-dom
// A new transaction dated ahead used to land in today's Working Balance unasked. It can now wait for its day as a
// one-time schedule: by default on new YNAB's rules, offered on YNAB 4's, and the same from the phone and desktop.
import '../support/dom';
import { afterEach, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { nextEntryDate, oneTime } from '../../src/engine/edit';
import { blankRow } from '../../src/desktop/model/register';
import { scheduleChange } from '../../src/desktop/model/schedules';
import { entryReducer, initialForm } from '../../src/ui/sheets/entry/entry-form';
import { act } from '../support/render';
import { openEntry } from '../support/entry-sheet';

const account = {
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
};
const TODAY = '2026-10-22';
const AHEAD = '2026-10-29';
const listsOn = (rules: 'ynab4' | 'nynab') => ({
  accounts: [account],
  categories: [{ id: 'FOOD', name: 'Food', group: 'Everyday', income: false }],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
  months: [],
  today: TODAY,
  newTransactionAccount: 'CHK',
  rules,
});

const sheets: Awaited<ReturnType<typeof openEntry>>[] = [];
afterEach(async () => {
  for (const s of sheets.splice(0)) await s.close();
});
const open = async (rules: 'ynab4' | 'nynab', editing?: Transaction) =>
  sheets[sheets.push(await openEntry(listsOn(rules), { editing })) - 1];
const repeat = (host: HTMLElement) => host.querySelector<HTMLSelectElement>('select[aria-label="Repeat"]')!;
const choose = (host: HTMLElement, value: string) =>
  act(() => {
    repeat(host).value = value;
    repeat(host).dispatchEvent(new Event('change', { bubbles: true }));
  });

it('says when a date may wait, and which rules wait by default', () => {
  expect(oneTime(TODAY, TODAY, 'nynab')).toBe('no');
  expect(oneTime('2026-10-01', TODAY, 'nynab')).toBe('no');
  expect(oneTime(AHEAD, TODAY, 'nynab')).toBe('default');
  expect(oneTime(AHEAD, TODAY, 'ynab4')).toBe('offered');
  expect(oneTime('2027-02-30', TODAY, 'nynab')).toBe('no');
  expect(nextEntryDate(AHEAD, TODAY, 'nynab')).toBe(TODAY);
  expect(nextEntryDate(AHEAD, TODAY, 'ynab4')).toBe(AHEAD);
  expect(nextEntryDate('2026-10-01', TODAY, 'nynab')).toBe('2026-10-01');
});

it('on nYNAB’s rules a date ahead is saved as Once, and says so', async () => {
  const s = await open('nynab');
  await s.amount('500');
  await s.category('Food');
  await s.date(AHEAD);
  expect(repeat(s.host).value).toBe('Once');
  expect(s.host.textContent).toContain('Enters the register on October 29, 2026');
  const change = await s.save();
  expect(change).toMatchObject({ addSchedule: { date: AHEAD, frequency: 'Once', amount: -5, categoryId: 'FOOD' } });
  // Desktop's Schedule button makes the same change.
  const row = { ...blankRow('CHK', AHEAD), categoryId: 'FOOD', outflow: '5' };
  expect(scheduleChange(row, 'Once', listsOn('nynab'))?.change).toEqual(change);
});

it('Never enters it now', async () => {
  const s = await open('nynab');
  await s.amount('500');
  await s.category('Food');
  await s.date(AHEAD);
  await choose(s.host, '');
  expect(await s.save()).toMatchObject({ add: { date: AHEAD, amount: -5 } });
});

it('on YNAB4’s rules it is entered as before, with Once offered', async () => {
  const s = await open('ynab4');
  expect(s.repeatOffered()).not.toContain('Once');
  await s.amount('500');
  await s.category('Food');
  await s.date(AHEAD);
  expect(repeat(s.host).value).toBe('');
  expect(s.repeatOffered()).toContain('Once');
  expect(await s.save()).toMatchObject({ add: { date: AHEAD } });
});

it('back on today it is a plain transaction again; a repeat the person picked stays', () => {
  const at = (f: ReturnType<typeof initialForm>, date: string) =>
    entryReducer(f, { type: 'date', date, once: oneTime(date, TODAY, 'nynab') });
  const once = at(initialForm(null, 'CHK', TODAY), AHEAD);
  expect(once.repeat).toBe('Once');
  expect(at(once, TODAY).repeat).toBeNull();
  const monthly = entryReducer(once, { type: 'repeat', repeat: 'Monthly', once: 'default' });
  expect(at(monthly, TODAY).repeat).toBe('Monthly');
  const never = entryReducer(once, { type: 'repeat', repeat: null, once: 'default' });
  expect(at(never, '2026-10-30').repeat).toBeNull();
});

it('a saved transaction is never turned into a schedule by its date, and moves to scheduled only when dated ahead', async () => {
  const saved = {
    id: 'T1',
    accountId: 'CHK',
    accountName: 'Checking',
    state: 'synced',
    payeeId: null,
    categoryId: 'FOOD',
    transferAccountId: null,
    split: false,
    date: '2026-10-01',
    payee: '',
    category: 'Food',
    memo: null,
    amount: -5,
    cleared: false,
    reconciled: false,
    flag: null,
  } as Transaction;
  const s = await open('nynab', saved);
  expect(s.host.textContent).not.toContain('Move to Scheduled Transactions');
  await s.date(AHEAD);
  expect(await s.save()).toMatchObject({ edit: 'T1' });
  const later = await open('nynab', { ...saved, date: AHEAD });
  expect(later.host.textContent).toContain('Move to Scheduled Transactions');
});
