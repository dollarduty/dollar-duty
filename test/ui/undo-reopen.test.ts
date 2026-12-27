// @vitest-environment happy-dom
// Tapping Undo on a saved transaction's toast takes the save back and reopens the entry sheet with exactly what was
// entered, so the person can fix it and Save straight away. A new transaction reopens as a new one; an edit reopens
// editing the restored transaction with the edited values. Closing the reopened sheet writes nothing.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { installIos } from '../../src/ui/kit';
import {
  BudgetProvider,
  createUiMemory,
  DeviceProvider,
  OpenBudgetProvider,
  UiMemoryProvider,
} from '../../src/ui/context';
import { Main } from '../../src/ui/shell/screen';
import type { Budget } from '../support/one-budget';
import { desktopBudget, offlinePhone } from '../support/phone';

installIos();

const ENTITIES: Record<string, unknown>[] = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  {
    entityType: 'account',
    entityId: 'CASH',
    accountName: 'Cash',
    accountType: 'Cash',
    onBudget: true,
    sortableIndex: 1,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Everyday', sortableIndex: 0 },
  { entityType: 'category', entityId: 'FOOD', masterCategoryId: 'M1', name: 'Food', sortableIndex: 0 },
  { entityType: 'category', entityId: 'FUN', masterCategoryId: 'M1', name: 'Fun', sortableIndex: 1 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop', enabled: true },
  { entityType: 'payee', entityId: 'P2', name: 'Cafe', enabled: true },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -25,
    payeeId: 'P1',
    categoryId: 'FOOD',
    memo: 'old memo',
    cleared: 'Uncleared',
    accepted: true,
  },
];

const NOW = new Date(2026, 11, 20, 12).getTime();

let host: HTMLElement | undefined;

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
});

afterEach(async () => {
  if (host) {
    await act(() => render(null, host!));
    host.remove();
  }
  host = undefined;
  vi.useRealTimers();
});

/** The phone's shell over `budget`, redrawing its view when the budget changes, as the real app does. */
function Phone({ budget, device }: { budget: Budget; device: Device }) {
  const [, redraw] = useState(0);
  const [memory] = useState(createUiMemory);
  useEffect(() => budget.watch(() => redraw((n) => n + 1)), [budget]);
  const view = budget.view();
  const open = budget.opened();
  return createElement(
    DeviceProvider,
    { value: device },
    createElement(
      UiMemoryProvider,
      { value: memory },
      createElement(
        BudgetProvider,
        { value: budget },
        createElement(OpenBudgetProvider, { value: open }, createElement(Main, { view, open, onSignOut: () => {} })),
      ),
    ),
  );
}

async function mount() {
  const phone = await offlinePhone(desktopBudget(ENTITIES));
  phone.origin.now = NOW;
  const device = {
    settings: phone.origin.settings,
    builtInAppKey: false,
    storageKept: () => phone.origin.kept,
    account: phone.origin.account,
    view: phone.origin.view,
    site: SITE,
  } as unknown as Device;
  await act(() => render(createElement(Phone, { budget: phone.budget, device }), host!));
  return phone;
}

const one = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const el = host!.querySelector<T>(selector);
  if (!el) throw new Error(`nothing matches ${selector}`);
  return el;
};
const tap = (el: Element) => act(() => (el as HTMLElement).click());
const sheet = () => host!.querySelector<HTMLElement>('ios-sheet');
const page = () => [...sheet()!.querySelectorAll('ios-page')].at(-1)!;
const rowWith = (text: string, root: Element = page()) => {
  const row = [...root.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
  if (!row) throw new Error(`no row starting "${text}" on ${root.getAttribute('heading')}`);
  return row;
};
const rows = () =>
  Object.fromEntries(
    [...sheet()!.querySelectorAll('.ios-group > button.ios-row, .ios-group > .ios-row')].map((r) => [
      r.querySelector('.ios-row-label')?.textContent ?? '',
      r.querySelector('.ios-row-value')?.textContent ?? '',
    ]),
  );
const choose = (select: HTMLSelectElement, value: string) =>
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

async function pick(row: string, label: string) {
  await tap(rowWith(row));
  await tap(rowWith(label));
  await vi.waitFor(() => {
    if (sheet()!.querySelectorAll('ios-page').length !== 1) throw new Error('still on a pushed page');
  });
}

async function typeAmount(digits: string) {
  if (!host!.querySelector('.keys')) await tap(one('.big-amount'));
  for (let left = one('.big-amount').textContent?.length ?? 0; left > 0; left--)
    await tap(one('.keys button[aria-label="back"]'));
  for (const d of digits) await tap(one(`.keys button[aria-label="${d}"]`));
  await tap(one('.key.done'));
}

const setMemo = (text: string) => setField('input[aria-label="Memo"]', text);

async function setDate(iso: string) {
  await tap(rowWith('Date'));
  const [y, m, d] = iso.split('-').map(Number);
  const label = new Intl.DateTimeFormat('en-US', { dateStyle: 'full' }).format(new Date(y, m - 1, d));
  await tap(one(`.cal-day[aria-label="${label}"]`));
  await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
}

async function setField(selector: string, text: string) {
  const input = one<HTMLInputElement>(selector);
  await act(() => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function rowOf(budget: Budget, id: string): Transaction | undefined {
  return budget
    .view()
    .accounts.flatMap((a) => a.transactions)
    .find((t) => t.id === id);
}

/** Opens Checking's register on the Accounts tab and taps the transaction row. */
async function openRegister() {
  const tab = [...host!.querySelectorAll<HTMLButtonElement>('.tabbar button')].find((b) =>
    b.textContent?.trim().startsWith('Accounts'),
  );
  await tap(tab!);
  await tap(
    [...host!.querySelectorAll<HTMLButtonElement>('button.acct')].find((b) => b.textContent?.includes('Checking'))!,
  );
  await tap(one('button.reg-open[aria-label^="Shop, "]'));
}

describe('Undo on a saved transaction toast', () => {
  it('reopens a new transaction with the values entered, and closing writes nothing', async () => {
    const { budget } = await mount();
    const view = budget.view();
    await tap(one('button[aria-label="Add Transaction"]'));

    await typeAmount('4567');
    await pick('Payee', 'Shop');
    await pick('Category', 'Food');
    await pick('Account', 'Cash');
    await setDate('2026-12-15');
    await setMemo('lunch');
    await tap(one('input[name="flag"][aria-label="Red"]'));
    expect(one<HTMLInputElement>('input[role="switch"]').checked).toBe(true);

    await tap(one('button[aria-label="Save"]'));
    const made = budget
      .view()
      .accounts.flatMap((a) => a.transactions)
      .find((t) => t.memo === 'lunch');
    expect(made).toMatchObject({
      accountId: 'CASH',
      amount: -45.67,
      payee: 'Shop',
      categoryId: 'FOOD',
      date: '2026-12-15',
      memo: 'lunch',
      cleared: true,
      flag: 'Red',
    });

    await vi.waitFor(() => expect(host!.querySelector('.toast-action')?.textContent).toBe('Undo'));
    await tap(one('.toast-action'));

    // The save is undone, and the sheet has opened again with every value just entered.
    expect(
      budget
        .view()
        .accounts.flatMap((a) => a.transactions)
        .find((t) => t.memo === 'lunch'),
    ).toBeUndefined();
    // A second quick tap where Undo was (now Redo) does not put it back: no double write.
    const again = host!.querySelector('.toast-action');
    if (again?.textContent === 'Redo') await tap(again);
    expect(
      budget
        .view()
        .accounts.flatMap((a) => a.transactions)
        .find((t) => t.memo === 'lunch'),
    ).toBeUndefined();
    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('New Transaction'));
    expect(one<HTMLSelectElement>('select[aria-label="Transaction type"]').value).toBe('out');
    expect(one('.big-amount .digits').textContent).toBe('45.67');
    expect(rows()).toMatchObject({ Payee: 'Shop', Category: 'Food', Account: 'Cash' });
    expect(rows().Date).toContain(view.currency.longDate('2026-12-15'));
    expect(one<HTMLInputElement>('input[aria-label="Memo"]').value).toBe('lunch');
    expect(one<HTMLInputElement>('input[role="switch"]').checked).toBe(true);
    expect(one<HTMLInputElement>('input[name="flag"][aria-label="Red"]').checked).toBe(true);
    expect(one<HTMLSelectElement>('select[aria-label="Repeat"]').value).toBe('');
    expect(page().classList.contains('with-pad')).toBe(false);

    await tap(one('ios-sheet button[aria-label="Close"]'));
    await vi.waitFor(() => expect(sheet()).toBeNull());
    expect(
      budget
        .view()
        .accounts.flatMap((a) => a.transactions)
        .find((t) => t.memo === 'lunch'),
    ).toBeUndefined();
    expect(budget.view().waiting).toBe(0);
  });

  it('reopens an edit over the restored transaction with the edited values, and closing writes nothing', async () => {
    const { budget } = await mount();
    const original = rowOf(budget, 'T1')!;
    await openRegister();
    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('Edit Transaction'));

    await typeAmount('4000');
    await choose(one<HTMLSelectElement>('select[aria-label="Transaction type"]'), 'in');
    await pick('Payee', 'Cafe');
    await pick('Category', 'Fun');
    await pick('Account', 'Cash');
    await setDate('2026-10-18');
    await setMemo('new memo');
    await tap(one('input[role="switch"]'));
    await tap(one('input[name="flag"][aria-label="Blue"]'));

    await tap(one('button[aria-label="Save"]'));
    expect(rowOf(budget, 'T1')).toMatchObject({
      accountId: 'CASH',
      amount: 40,
      payee: 'Cafe',
      categoryId: 'FUN',
      date: '2026-10-18',
      memo: 'new memo',
      cleared: true,
      flag: 'Blue',
    });

    await vi.waitFor(() => expect(host!.querySelector('.toast-action')?.textContent).toBe('Undo'));
    await tap(one('.toast-action'));

    // The edit is undone (the original is back), and the sheet edits that transaction with the edited values.
    expect(rowOf(budget, 'T1')).toMatchObject({
      accountId: original.accountId,
      amount: original.amount,
      payee: original.payee,
      categoryId: original.categoryId,
      date: original.date,
      memo: original.memo,
      cleared: original.cleared,
      flag: original.flag,
    });
    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('Edit Transaction'));
    expect(one<HTMLSelectElement>('select[aria-label="Transaction type"]').value).toBe('in');
    expect(one('.big-amount .digits').textContent).toBe('40.00');
    expect(rows()).toMatchObject({ Payee: 'Cafe', Category: 'Fun', Account: 'Cash' });
    expect(rows().Date).toContain(budget.view().currency.longDate('2026-10-18'));
    expect(one<HTMLInputElement>('input[aria-label="Memo"]').value).toBe('new memo');
    expect(one<HTMLInputElement>('input[role="switch"]').checked).toBe(true);
    expect(one<HTMLInputElement>('input[name="flag"][aria-label="Blue"]').checked).toBe(true);

    await tap(one('ios-sheet button[aria-label="Close"]'));
    await vi.waitFor(() => expect(sheet()).toBeNull());
    expect(rowOf(budget, 'T1')).toMatchObject({
      accountId: original.accountId,
      amount: original.amount,
      payee: original.payee,
      categoryId: original.categoryId,
      date: original.date,
      memo: original.memo,
      cleared: original.cleared,
      flag: original.flag,
    });
    expect(budget.view().waiting).toBe(0);
  });

  it('saves a reopened edit as a new edit, not as already saved', async () => {
    const { budget } = await mount();
    const original = rowOf(budget, 'T1')!;
    await openRegister();
    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('Edit Transaction'));
    await typeAmount('4000');
    await setMemo('first edit');
    await tap(one('button[aria-label="Save"]'));

    await vi.waitFor(() => expect(host!.querySelector('.toast-action')?.textContent).toBe('Undo'));
    await tap(one('.toast-action'));
    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('Edit Transaction'));
    expect(rowOf(budget, 'T1')).toMatchObject({ amount: original.amount, memo: original.memo });

    await setMemo('fixed edit');
    await tap(one('button[aria-label="Save"]'));
    await vi.waitFor(() => expect(sheet()).toBeNull());
    expect(rowOf(budget, 'T1')).toMatchObject({
      id: 'T1',
      amount: -40,
      memo: 'fixed edit',
      payee: original.payee,
      categoryId: original.categoryId,
    });
    expect(budget.view().waiting).toBe(1);
  });

  it('reopens a new split with its lines, and closing writes nothing', async () => {
    const { budget } = await mount();
    await tap(one('button[aria-label="Add Transaction"]'));
    await typeAmount('3000');
    await pick('Payee', 'Shop');
    await tap(rowWith('Category'));
    await tap(rowWith('Split Across Categories'));
    await vi.waitFor(() => expect(sheet()!.querySelectorAll('ios-page').length).toBe(2));

    await tap(rowWith('Category'));
    await tap(rowWith('Food'));
    await vi.waitFor(() => expect(sheet()!.querySelectorAll('ios-page').length).toBe(2));
    await setField('input[aria-label="Line 1 amount"]', '10.00');
    await setField('input[aria-label="Line 1 memo"]', 'part one');

    const lineCategories = [...page().querySelectorAll<HTMLElement>('button.ios-row')].filter(
      (b) => b.querySelector('.ios-row-label')?.textContent === 'Category',
    );
    await tap(lineCategories[1]);
    await tap(rowWith('Fun'));
    await vi.waitFor(() => expect(sheet()!.querySelectorAll('ios-page').length).toBe(2));
    await setField('input[aria-label="Line 2 amount"]', '20.00');
    await setField('input[aria-label="Line 2 memo"]', 'part two');

    await act(() => (one('ios-nav-stack') as unknown as { pop(): void }).pop());
    await vi.waitFor(() => expect(sheet()!.querySelectorAll('ios-page').length).toBe(1));
    await tap(one('button[aria-label="Save"]'));
    const made = budget
      .view()
      .accounts.flatMap((a) => a.transactions)
      .find((t) => t.split);
    expect(made).toMatchObject({
      amount: -30,
      payee: 'Shop',
      lines: [
        { categoryId: 'FOOD', amount: -10, memo: 'part one' },
        { categoryId: 'FUN', amount: -20, memo: 'part two' },
      ],
    });

    await vi.waitFor(() => expect(host!.querySelector('.toast-action')?.textContent).toBe('Undo'));
    await tap(one('.toast-action'));
    expect(
      budget
        .view()
        .accounts.flatMap((a) => a.transactions)
        .find((t) => t.split),
    ).toBeUndefined();

    await vi.waitFor(() => expect(sheet()?.getAttribute('label')).toBe('New Transaction'));
    expect(rows().Category).toBe('Split (2)');
    await tap(rowWith('Category'));
    await vi.waitFor(() => expect(sheet()!.querySelectorAll('ios-page').length).toBe(2));
    expect(one<HTMLInputElement>('input[aria-label="Line 1 amount"]').value).toBe('10');
    expect(one<HTMLInputElement>('input[aria-label="Line 2 amount"]').value).toBe('20');
    expect(one<HTMLInputElement>('input[aria-label="Line 1 memo"]').value).toBe('part one');
    expect(one<HTMLInputElement>('input[aria-label="Line 2 memo"]').value).toBe('part two');
    const categoriesShown = [...page().querySelectorAll('.ios-row')]
      .filter((r) => r.querySelector('.ios-row-label')?.textContent === 'Category')
      .map((r) => r.querySelector('.ios-row-value')?.textContent);
    expect(categoriesShown).toEqual(['Food', 'Fun']);

    await tap(one('ios-sheet button[aria-label="Close"]'));
    await vi.waitFor(() => expect(sheet()).toBeNull());
    expect(
      budget
        .view()
        .accounts.flatMap((a) => a.transactions)
        .find((t) => t.split),
    ).toBeUndefined();
    expect(budget.view().waiting).toBe(0);
  });
});
