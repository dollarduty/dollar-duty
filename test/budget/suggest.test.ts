// Desktop's register search drop-down (src/engine/budget/view/suggest.ts), against desktop's items and
// each item's filter(): what shows for the term being typed, in desktop's order, and what picking one puts in the search.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { searchSuggestions, withSuggestion } from '../../src/engine/budget/view/suggest';
import { registerMonths, searchRows } from '../../src/engine/budget/view/view';
import { budget } from '../support/search-budget';

const TODAY = '2026-10-26';
const rows = (text: string, register = 'ACC') =>
  searchSuggestions(budget(), emptyLog(), register, text, TODAY).map((s) => `${s.prefix}${s.description} → ${s.text}`);
const ids = (query: string, register = 'ACC', months?: { from: string; to: string }) =>
  searchRows(budget(), emptyLog(), register, query, TODAY, months)
    .rows.map((t) => t.id)
    .sort();
const FINDS = (t: string) => [
  `Find "${t}" in any field → ${t}`,
  `Payee: Find "${t}" in the payee → Payee: ${t}`,
  `Category: Find "${t}" in the category → Category: ${t}`,
  `Memo: Find "${t}" in the memo → Memo: ${t}`,
  `Check:Find "${t}" in the check number → Check:${t}`,
];
const HINT = 'Dates(Enter dates as MM/DD/YYYY) → null';

describe('the search drop-down', () => {
  it('offers the payees a term is part of, then the finds, for the term after the last comma', () => {
    expect(rows('flag: Red, payee: sh')).toEqual([
      HINT,
      'Payee: Shop → Payee: Shop',
      'Payee: Shoprite → Payee: Shoprite',
      ...FINDS('payee: sh'),
    ]);
    expect(rows('a, ')).toEqual([]);
    expect(rows('')).toEqual([]);
  });

  it('offers accounts only in the all-accounts register, and a transfer payee by its account', () => {
    expect(rows('vis', 'all')).toEqual([
      HINT,
      'Account: Visa → Account: Visa',
      'Payee: Transfer : Visa → Payee: Transfer : Visa',
      ...FINDS('vis'),
    ]);
    expect(rows('vis')).not.toContain('Account: Visa → Account: Visa');
    expect(rows('acc', 'all').slice(1, 4)).toEqual([
      'Account: Budget Accounts → Account: Budget Accounts',
      'Account: Bank → Account: Bank',
      'Account: Visa → Account: Visa',
    ]);
  });

  it('reads a number as each amount filter and a date as On, Before and After', () => {
    expect(rows('12').slice(1, 7)).toEqual([
      'Outflow:Outflow equals $12.00 → Outflow:12',
      'Outflow:Outflow more or equal to $12.00 → Outflow: >12',
      'Outflow:Outflow less or equal to $12.00 → Outflow: <12',
      'Inflow:Inflow equals $12.00 → Inflow:12',
      'Inflow:Inflow more or equal to $12.00 → Inflow: >12',
      'Inflow:Inflow less or equal to $12.00 → Inflow: <12',
    ]);
    expect(rows('outflow: >5').slice(1, 2)).toEqual(['Outflow:Outflow more or equal to $5.00 → Outflow: >5']);
    expect(rows('10/5').slice(0, 3)).toEqual([
      'On:On 10/05/2026 → On:10/5',
      'Before:On or before 10/05/2026 → Before:10/5',
      'After:On or after 10/05/2026 → After:10/5',
    ]);
  });

  it('matches a master category by its categories, and "Master: Sub" by both', () => {
    expect(rows('groc').slice(1, 4)).toEqual([
      'Category: Everyday → Category: Everyday',
      'Category: Everyday: Groceries → Category: Everyday: Groceries',
      'Category: Everyday: Groceries Out → Category: Everyday: Groceries Out',
    ]);
    expect(rows('everyday: fu').slice(1, 3)).toEqual([
      'Category: Everyday → Category: Everyday',
      'Category: Everyday: Fuel → Category: Everyday: Fuel',
    ]);
    expect(
      searchSuggestions(budget(), emptyLog(), 'ACC', 'every', TODAY).find((s) => s.description === 'Everyday')?.heading,
    ).toBe(true);
  });

  it('offers the flags, cleared states and problems by name, and Income: for a month', () => {
    expect(rows('pur')).toContain('Flag: Purple → Flag: Purple');
    expect(rows('recon')).toEqual(
      expect.arrayContaining([
        'Is: Reconciled → Is: Reconciled',
        'Is: Cleared or Reconciled → Is: Cleared or Reconciled',
        'Is: Unreconciled → Is: Unreconciled',
      ]),
    );
    expect(rows('needs')).toContain('Is:NeedsCategory → Is:NeedsCategory');
    expect(rows('income: Oct')).toContain("Income:(Enter month like 'Income: October 2026') → Income:Oct");
  });

  it('puts the row picked in place of the term being typed, and the search finds what the row says', () => {
    const picked = withSuggestion('flag: Red, payee: sh', 'Payee: Shop');
    expect(picked).toBe('flag: Red, Payee: Shop, ');
    expect(withSuggestion('sho', 'Payee: Shoprite')).toBe('Payee: Shoprite, ');
    // "Payee: Shop" is the payee itself, not every payee with "Shop" in it.
    expect(ids('Payee: Shop')).toEqual(['T1', 'T3', 'T8', 'T9']);
    expect(ids(picked)).toEqual(['T1']);
  });
});

describe('the Dates button', () => {
  it('chooses among the register’s months, and narrows the register with no search typed', () => {
    expect(registerMonths(budget(), emptyLog(), 'ACC', TODAY)).toEqual({ from: '2026-09', to: '2026-10' });
    expect(registerMonths(budget(), emptyLog(), 'nothing', TODAY)).toEqual({ from: '2026-10', to: '2026-10' });
    expect(ids('', 'ACC', { from: '2026-09', to: '2026-09' })).toEqual(['T5']);
    expect(ids('payee: Employer', 'ACC', { from: '2026-10', to: '2026-10' })).toEqual(['T4']);
  });
});
