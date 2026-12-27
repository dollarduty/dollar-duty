// Desktop's register search (src/engine/budget/view/search.ts), case by case against what RegisterSearchItem and its
// searchItems do with the same text.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { parseSearchDate } from '../../src/engine/budget/view/search';
import { categorySearch, searchRows } from '../../src/engine/budget/view/view';

import { budget } from '../support/search-budget';

const TODAY = '2026-10-26';
const find = (query: string, register = 'all', month?: string, synced = budget()) => {
  const r = searchRows(synced, emptyLog(), register, query, TODAY, month ? { from: month, to: month } : undefined);
  return { ids: r.rows.map((t) => t.id).sort(), total: r.total };
};

describe('plain text, as AdaptiveSearchItem looks for it', () => {
  it('matches payee, category, memo or check number, case aside, and a number as the outflow or inflow', () => {
    expect(find('milk').ids).toEqual(['T1']);
    expect(find('GROCERIES').ids).toEqual(['T1', 'T2', 'T3']);
    expect(find('104').ids).toEqual(['T2']);
    // A number is the whole amount, not its digits.
    expect(find('12.5').ids).toEqual(['T2']);
    expect(find('12').ids).toEqual([]);
    expect(find('transfer : visa').ids).toEqual(['T6']);
  });

  it('adds up a split by its matching lines alone', () => {
    expect(find('week')).toEqual({ ids: ['T3'], total: -70 });
    // A mark once false stays false: "shop" marks the split's lines false and "everyday" the split itself, so desktop
    // leaves it out though each term matched it.
    expect(find('shop, everyday')).toEqual({ ids: ['T1', 'T2', 'T8'], total: -61.5 });
  });

  it('wants every comma-separated term', () => {
    expect(find('shop, milk').ids).toEqual(['T1']);
    expect(find('shop, nothing').ids).toEqual([]);
  });
});

describe('fields', () => {
  it('payee: equal to a payee is that one alone, else part of a name; terms of one kind are either', () => {
    expect(find('payee: shop').ids).toEqual(['T1', 'T3', 'T8', 'T9']);
    expect(find('payee: rite').ids).toEqual(['T2']);
    expect(find('payee: Shop, payee: Shoprite').ids).toEqual(['T1', 'T2', 'T3', 'T8', 'T9']);
  });

  it('category: by "Master: Name", exact or in part; empty is the uncategorized', () => {
    expect(find('category: Everyday: Groceries')).toEqual({ ids: ['T1', 'T3'], total: -40 - 70 });
    expect(find('category: groceries').ids).toEqual(['T1', 'T2', 'T3']);
    expect(find('category:').ids).toEqual(['T6', 'T6_T_0', 'T7', 'T7_T_0', 'T9']);
    expect(find('category: Income: Available next month').ids).toEqual(['T4']);
  });

  it('memo:, check:, flag: and account:', () => {
    expect(find('memo: wee').ids).toEqual(['T3']);
    expect(find('check: 10').ids).toEqual(['T2']);
    expect(find('flag: red').ids).toEqual(['T1']);
    expect(find('flag: red, flag: none').ids).toHaveLength(11);
    expect(find('account: visa').ids).toEqual(['T6_T_0']);
    expect(find('account: Off-Budget Accounts').ids).toEqual(['T7_T_0']);
    // Nothing to look for matches nothing.
    expect(find('account:').ids).toEqual([]);
  });

  it('is: cleared, reconciled, approval, the error icons, expense', () => {
    expect(find('is: cleared').ids).toEqual(['T1']);
    expect(find('is: cleared or reconciled').ids).toEqual(['T1', 'T3']);
    expect(find('is: unreconciled').ids).not.toContain('T3');
    expect(find('is: unapproved').ids).toEqual(['T8']);
    expect(find('is: reminder').ids).toEqual(['T8']);
    // Uncategorized in a budget account, and a transfer to an off-budget one.
    expect(find('is: needscategory').ids).toEqual(['T7', 'T9']);
    // A transfer between budget accounts isn't spending; one leaving the budget is.
    expect(find('is: expense').ids).not.toContain('T6');
    expect(find('is: expense').ids).toContain('T7');
    expect(find('is: expense').ids).not.toContain('T4');
    expect(find('is: nonsense').ids).toHaveLength(11);
  });

  it('outflow: and inflow:, equal, more or less', () => {
    expect(find('outflow: 40').ids).toEqual(['T1']);
    // "More" takes the amount itself too.
    expect(find('outflow: >50').ids).toEqual(['T3', 'T6', 'T7']);
    expect(find('inflow: >100').ids).toEqual(['T4', 'T5']);
    // "Less" is any amount up to it, outflows included.
    expect(find('inflow: <100').ids).not.toContain('T4');
    expect(find('inflow: <100').ids).toContain('T1');
    // A split by its lines: 70 out.
    expect(find('outflow: 70')).toEqual({ ids: ['T3'], total: -70 });
  });

  it('income: a month’s income, this month’s and last month’s for next', () => {
    expect(find('income: October 2026').ids).toEqual([]);
    expect(find('income: November 2026').ids).toEqual(['T4']);
    expect(find('income: Sep 2026').ids).toEqual(['T5']);
  });
});

describe('dates, read as the budget writes them', () => {
  it('on:, after: and before: in the US order, a year left out being this year', () => {
    expect(find('on: 10/2/2026').ids).toEqual(['T1']);
    expect(find('after: 10/15, before: 10/16').ids).toEqual(['T8', 'T9']);
    expect(find('on: 2026-10-02').ids).toEqual([]);
  });

  it('day first where the budget writes it so, and a decimal comma between digits', () => {
    const india = budget('de_DE');
    expect(find('on: 2.10.2026', 'all', undefined, india).ids).toEqual(['T1']);
    expect(find('12,5', 'all', undefined, india).ids).toEqual(['T2']);
  });

  it('reads a typed date as desktop does', () => {
    const us = { dateOrder: 'MDY', dateSeparator: '/', today: TODAY } as const;
    expect(parseSearchDate('102626', us)).toBe('2026-10-26');
    expect(parseSearchDate('10262026', us)).toBe('2026-10-26');
    expect(parseSearchDate('1/2/75', us)).toBe('1975-01-02');
    expect(parseSearchDate('2/30/2026', us)).toBe('2026-03-02');
    expect(parseSearchDate('soon', us)).toBe(null);
  });
});

describe('a register and a month', () => {
  it('keeps to its account, and to a month as desktop’s date filter does', () => {
    expect(find('', 'CARD').ids).toEqual(['T6_T_0']);
    expect(find('', 'all', '2026-09').ids).toEqual(['T5']);
  });

  it('drills into a category as desktop’s budget does', () => {
    const synced = budget();
    expect(categorySearch(synced, emptyLog(), 'FOOD')).toBe('Category: Everyday: Groceries, ');
    expect(find(categorySearch(synced, emptyLog(), 'FOOD'), 'all', '2026-10')).toEqual({
      ids: ['T1', 'T3'],
      total: -110,
    });
  });
});
