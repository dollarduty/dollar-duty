import { describe, expect, it } from 'vitest';
import { categoryOptions, payeeOptions } from '../../src/desktop/model/register';
import { findAll, findCategories, findScore } from '../../src/engine/words/find';

const names = ['Starbucks', 'Whole Foods Market', "McDonald's", 'Café Rio', 'Home Depot', 'Stop & Shop', 'Target'];
const find = (q: string) => findAll(names, q, (n) => n);

describe('findScore', () => {
  it('finds a name by any part, ignoring case, accents and punctuation', () => {
    expect(find('bucks')).toEqual(['Starbucks']);
    expect(find('mcdonalds')).toEqual(["McDonald's"]);
    expect(find('cafe')).toEqual(['Café Rio']);
    expect(find('stopshop')).toEqual(['Stop & Shop']);
  });

  it('lets word starts stand for the words', () => {
    expect(find('wf')).toEqual(['Whole Foods Market']);
    expect(find('whfo')).toEqual(['Whole Foods Market']);
    expect(find('hdep')).toEqual(['Home Depot']);
  });

  it('forgives one slip from four letters on, not before', () => {
    expect(find('starbuks')).toEqual(['Starbucks']);
    expect(find('tagret')).toEqual(['Target']);
    expect(find('depto')).toEqual(['Home Depot']);
    expect(find('trg')).toEqual([]);
    expect(find('zzzz')).toEqual([]);
  });

  it('ranks exact, then the start, then a word start, then inside, then initials, then a slip', () => {
    expect(findScore('Target', 'target')).toBe(0);
    expect(findScore('Target', 'tar')).toBe(1);
    expect(findScore('Home Depot', 'dep')).toBe(2);
    expect(findScore('Starbucks', 'buck')).toBe(3);
    expect(findScore('Whole Foods', 'wf')).toBe(4);
    expect(findScore('Starbucks', 'starbuks')).toBe(5);
    expect(findAll(['Gas Station', 'Vegas Trip', 'Gas'], 'gas', (n) => n)).toEqual([
      'Gas',
      'Gas Station',
      'Vegas Trip',
    ]);
  });
});

describe('findCategories', () => {
  const cats = [
    { name: 'Groceries', group: 'Everyday' },
    { name: 'Dining Out', group: 'Everyday' },
    { name: 'Rent', group: 'Monthly Bills' },
    { name: 'Groceries Bulk', group: 'Savings Goals' },
    { name: 'Gifts', group: 'Savings Goals' },
  ];
  it("keeps each group together, the best group first, and matches a group's name", () => {
    expect(findCategories(cats, 'grocery').map((c) => c.name)).toEqual(['Groceries', 'Groceries Bulk']);
    expect(findCategories(cats, 'savings').map((c) => c.name)).toEqual(['Groceries Bulk', 'Gifts']);
    expect(findCategories(cats, 'bills').map((c) => c.name)).toEqual(['Rent']);
    expect(findCategories(cats, '').map((c) => c.name)).toEqual(cats.map((c) => c.name));
  });
});

describe('desktop register lists find the same way', () => {
  const payees = names.map((name, i) => ({ id: `p${i}`, name }));
  const lists = { payees, accounts: [], categories: [{ id: 'c1', name: 'Groceries', group: 'Everyday' }] } as never;
  it('payees and categories', () => {
    expect(
      payeeOptions('starbuks', lists, null, false).flatMap((o) => (o.kind === 'payee' ? [o.payee.name] : [])),
    ).toEqual(['Starbucks']);
    expect(categoryOptions('grocries', lists).map((c) => c.name)).toEqual(['Groceries']);
    // The same name but for case and punctuation is that payee: no "Create" for a near-duplicate.
    expect(payeeOptions('mcdonalds', lists, null, false).map((o) => o.kind)).toEqual(['payee']);
  });
});
