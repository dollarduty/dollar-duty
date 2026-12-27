// @vitest-environment happy-dom
// The category transactions sheet's Largest sort: the tape by spend, biggest first, ties in date order, refunds last,
// and the card spending moved in sorted with the rest.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { CategoryTransactionsSheet, byLargest, tape } from '../../src/ui/tabs/budget/category-transactions-sheet';
import { category, currency, monthOf } from '../support/plan';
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

function mount() {
  const budgeted = 150;
  const activity = -175;
  const months = [monthOf('2026-10', { C1: [budgeted * 100, activity * 100, (budgeted + activity) * 100] })];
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

describe('byLargest', () => {
  it('orders the tape by spend, biggest first, with refunds last', () => {
    const st = tape(rows, amounts);
    expect(st.map((s) => [s.key, s.spend])).toEqual([
      ['T3', -15],
      ['T2', 90],
      ['T1', 100],
    ]);
    expect(byLargest(st).map((s) => [s.key, s.spend])).toEqual([
      ['T1', 100],
      ['T2', 90],
      ['T3', -15],
    ]);
  });

  it('keeps date order on ties', () => {
    const tied = [tx('T1', '2026-10-03', -50, 'A'), tx('T2', '2026-10-09', -50, 'B'), tx('T3', '2026-10-20', -50, 'C')];
    const st = tape(tied, { T1: -50, T2: -50, T3: -50 });
    expect(st.map((s) => s.key)).toEqual(['T3', 'T2', 'T1']);
    expect(byLargest(st).map((s) => s.key)).toEqual(['T3', 'T2', 'T1']);
  });

  it('sorts card spending moved in with the transactions by its spend', () => {
    const pay = tx('P', '2026-10-05', -50, 'Payment');
    const st = tape([pay], { P: -50 }, [
      { categoryId: 'G', name: 'Everyday: Groceries', amount: 30 },
      { categoryId: 'F', name: 'Everyday: Fuel', amount: 80 },
    ]);
    expect(st.map((s) => [s.key, s.spend])).toEqual([
      ['P', 50],
      ['moved:F', -80],
      ['moved:G', -30],
    ]);
    expect(byLargest(st).map((s) => [s.key, s.spend])).toEqual([
      ['P', 50],
      ['moved:G', -30],
      ['moved:F', -80],
    ]);
  });

  it('does not reorder the tape it is given', () => {
    const st = tape(rows, amounts);
    byLargest(st);
    expect(st.map((s) => s.key)).toEqual(['T3', 'T2', 'T1']);
  });
});

describe('the sheet’s Largest mode', () => {
  it('switches to largest first, hides the cut line, and keeps the total and over note', async () => {
    const el = mount();
    const sort = [...el.querySelectorAll<HTMLElement>('.tape-sort button')];
    expect(sort.map((b) => b.textContent)).toEqual(['Date', 'Largest']);
    expect(sort[0].getAttribute('aria-checked')).toBe('true');
    await act(() => sort[1].click());
    expect(sort[1].getAttribute('aria-checked')).toBe('true');
    expect([...el.querySelectorAll('.bal-tape .row .who b')].map((n) => n.textContent)).toEqual([
      'Garage',
      'Tyres',
      'Garage refund',
    ]);
    expect(el.querySelector('.bal-tape .cut')).toBeNull();
    expect(el.querySelector('.bal-tape .tot b')?.textContent).toBe('$175.00');
    expect(el.querySelector('.bal-tape .note')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '$25.00 over the $150.00 you had',
    );
    await act(() => sort[0].click());
    expect(el.querySelector('.bal-tape .cut')).not.toBeNull();
  });
});
