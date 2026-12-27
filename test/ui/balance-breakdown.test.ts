// @vitest-environment happy-dom
// The sheet a category's balance pill opens: its bar's figures are the month's own and add up to the pill, its tape
// runs newest first with each row's amount, a red line marks where the money ran out, and a tap on a row edits it.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { CategoryTransactionsSheet, tape } from '../../src/ui/tabs/budget/category-transactions-sheet';
import { category, currency, money, monthOf } from '../support/plan';
import { clearPhone, withBudget } from '../support/provider';

const tx = (id: string, date: string, amount: number, payee: string): Transaction =>
  ({
    id,
    accountId: 'ACC',
    accountName: 'Visa',
    date,
    amount,
    payee,
    payeeId: null,
    category: 'Car Repair',
    categoryId: 'C1',
    transferAccountId: null,
    memo: null,
    cleared: false,
    reconciled: false,
    flag: null,
    split: false,
  }) as Transaction;

// Newest first, as the search lists them: $150 budgeted, $100 then $90 spent, a $15 refund last.
const rows = [
  tx('T3', '2026-10-20', 15, 'Garage refund'),
  tx('T2', '2026-10-09', -90, 'Tyres'),
  tx('T1', '2026-10-03', -100, 'Garage'),
];
const amounts = { T1: -100, T2: -90, T3: 15 };

let root: HTMLElement | null = null;
afterEach(() => {
  if (root) render(null, root);
  root?.remove();
  root = null;
  for (const s of document.querySelectorAll('ios-sheet')) s.remove();
  clearPhone();
});

function mount(carriedIn = 0) {
  const budgeted = 150;
  const activity = -175;
  const months = [
    monthOf('2026-10', { C1: [budgeted * 100, activity * 100, (carriedIn + budgeted + activity) * 100] }),
  ];
  const budget = { activity: () => ({ rows, amounts, moved: [], total: -175 }) };
  root = document.createElement('div');
  document.body.append(root);
  render(
    withBudget(
      createElement(CategoryTransactionsSheet, {
        budget,
        view: { currency, months },
        month: '2026-10',
        category: category('C1', 'Car', 'Car Repair'),
        onChange: () => undefined,
        onClose: () => {},
      }),
    ),
    root,
  );
  return root;
}
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('tape', () => {
  it('runs newest first, a refund taking off, and starts on the month’s spending', () => {
    expect(tape(rows, amounts).map((s) => [s.key, s.spend, s.after])).toEqual([
      ['T3', -15, 175],
      ['T2', 90, 190],
      ['T1', 100, 100],
    ]);
  });
  it('lists the card spending each category moved in under the transactions, so it sums to the Activity figure', () => {
    // A card's payment category: a $50 payment, then $30 of Groceries' card spending funded into it.
    const pay = tx('P', '2026-10-05', -50, 'Payment');
    const st = tape([pay], { P: -50 }, [{ categoryId: 'G', name: 'Everyday: Groceries', amount: 30 }]);
    expect(st.map((s) => [s.key, s.spend, s.after])).toEqual([
      ['P', 50, 20],
      ['moved:G', -30, -30],
    ]);
  });
});

describe('the balance sheet', () => {
  it('shows the month’s carried, budgeted and spent, which add up to the pill', () => {
    const el = mount(20);
    expect([...el.querySelectorAll('.bal-legend b')].map(text)).toEqual(['$20.00', '$150.00', '$175.00']);
    expect(text(el.querySelector('.bal-line .avail'))).toBe(money(-500));
  });

  it('draws the rows with their amounts only, and the line where the money ran out', () => {
    const el = mount();
    const items = [...el.querySelectorAll('.bal-tape > *')]
      .map((n) =>
        n.classList.contains('cut')
          ? `cut: ${text(n)}`
          : n.classList.contains('row')
            ? `${text(n.querySelector('.who b'))} ${text(n.querySelector('.fig'))}`
            : null,
      )
      .filter(Boolean);
    expect(items).toEqual([
      `Garage refund +${money(1500)}`,
      `Tyres ${money(-9000)}`,
      'cut: Ran out here · $150.00 available',
      `Garage ${money(-10000)}`,
    ]);
    expect(text(el.querySelector('.tot b'))).toBe('$175.00');
    expect(text(el.querySelector('.bal-tape .note'))).toBe('$25.00 over the $150.00 you had');
  });

  it('has no money line when nothing ran out', () => {
    const el = mount(100);
    expect(el.querySelector('.cut')).toBeNull();
    expect(el.querySelector('.bal-tape .note')).toBeNull();
  });

  it('opens a tapped row in the entry sheet to edit', async () => {
    const el = mount();
    await act(() => el.querySelector<HTMLElement>('.bal-tape .row')!.click());
    expect([...document.querySelectorAll('ios-sheet')].map((s) => s.getAttribute('label'))).toEqual([
      'Car Repair, October',
      'Edit Transaction',
    ]);
  });

  it('comes up at full height', () => {
    mount();
    expect(document.querySelector('ios-sheet')!.hasAttribute('detent')).toBe(false);
  });

  it('shows each row’s activity as the register does: a spend negative, a refund positive', () => {
    const el = mount();
    expect([...el.querySelectorAll('.bal-tape .row .amt')].map(text)).toEqual([
      `+${money(1500)}`,
      money(-9000),
      money(-10000),
    ]);
    expect([...el.querySelectorAll('.bal-tape .row .amt')].map((n) => n.classList.contains('in'))).toEqual([
      true,
      false,
      false,
    ]);
  });
});
