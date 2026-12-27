// The register's filters are its search text (filter-terms.ts): the header's balances, the Filter menu and the chips all
// add and remove its terms, so they never disagree with the rows.
import { describe, expect, it } from 'vitest';
import { chipWords, CLEARED, hasTerm, joinTerms, splitTerms, statusTerm, toggleTerm, UNCLEARED, withoutStatus, withoutTerm, withTerm } from '../../src/engine/budget/view/filter-terms';

describe('splitTerms', () => {
  it('keeps the terms ended with a comma as chips, the rest as what is typed', () => {
    expect(splitTerms('Is:Uncleared, Payee: Shell, gro')).toEqual({ terms: ['Is:Uncleared', 'Payee: Shell'], text: 'gro' });
    expect(splitTerms('Category: Food: Groceries, ')).toEqual({ terms: ['Category: Food: Groceries'], text: '' });
    expect(splitTerms('')).toEqual({ terms: [], text: '' });
  });
  it('keeps a decimal comma in its amount', () => {
    expect(splitTerms('Outflow: 12,50, ', true)).toEqual({ terms: ['Outflow: 12,50'], text: '' });
    expect(splitTerms('Outflow: 12,50', true)).toEqual({ terms: [], text: 'Outflow: 12,50' });
  });
  it('round-trips with joinTerms', () => {
    const q = joinTerms(['Is:Uncleared', 'Flag: Red'], 'shell');
    expect(q).toBe('Is:Uncleared, Flag: Red, shell');
    expect(splitTerms(q)).toEqual({ terms: ['Is:Uncleared', 'Flag: Red'], text: 'shell' });
  });
});

describe('the header balances', () => {
  it('Uncleared toggles its term and keeps the other filters', () => {
    const on = toggleTerm('Payee: Shell, ', UNCLEARED);
    expect(on).toBe('Is:Uncleared, Payee: Shell, ');
    expect(hasTerm(on, UNCLEARED)).toBe(true);
    expect(toggleTerm(on, UNCLEARED)).toBe('Payee: Shell, ');
  });
  it('Cleared replaces Uncleared: one cleared state at a time', () => {
    const q = toggleTerm(toggleTerm('', UNCLEARED), CLEARED);
    expect(q).toBe('Is:Cleared or Reconciled, ');
    expect(statusTerm(q)).toBe(CLEARED);
  });
  it('finds a typed term however it is spaced or cased', () => {
    expect(hasTerm('is: uncleared', UNCLEARED)).toBe(true);
    expect(withoutStatus('is:uncleared, Flag: Red, ')).toBe('Flag: Red, ');
  });
  it('Working Balance takes the cleared state off and nothing else', () => {
    expect(withoutStatus('Flag: Red, Is:Uncleared, memo')).toBe('Flag: Red, memo');
    expect(withoutStatus('Flag: Red, ')).toBe('Flag: Red, ');
  });
});

describe('withTerm and withoutTerm', () => {
  it('adds a term once, after the others, and keeps what is typed', () => {
    expect(withTerm('Flag: Red, sh', 'Flag: Blue')).toBe('Flag: Red, Flag: Blue, sh');
    expect(withTerm('Flag: Red, ', 'flag: red')).toBe('Flag: Red, ');
  });
  it('removes a chip or the typed term', () => {
    expect(withoutTerm('Flag: Red, Is:Unapproved, ', 'Flag: Red')).toBe('Is:Unapproved, ');
    expect(withoutTerm('Flag: Red, Is:Unapproved', 'is:unapproved')).toBe('Flag: Red, ');
  });
});

describe('chipWords', () => {
  it('says each term in plain words, never the search syntax', () => {
    expect(chipWords('Is:Uncleared')).toEqual({ kind: null, value: 'Uncleared' });
    expect(chipWords(CLEARED)).toEqual({ kind: null, value: 'Cleared' });
    expect(chipWords('Is:Unapproved')).toEqual({ kind: null, value: 'To approve' });
    expect(chipWords('Is:NeedsCategory')).toEqual({ kind: null, value: 'Needs a category' });
    expect(chipWords('Flag: red')).toEqual({ kind: null, value: 'Red flag', flag: 'Red' });
    expect(chipWords('Flag: None')).toEqual({ kind: null, value: 'No flag' });
    expect(chipWords('Payee: Shell')).toEqual({ kind: 'Payee', value: 'Shell' });
    expect(chipWords('Payee: ')).toEqual({ kind: 'Payee', value: '(Blank)' });
    expect(chipWords('Memo: rent')).toEqual({ kind: 'Memo has', value: 'rent' });
    expect(chipWords('Before: 12/01/2026')).toEqual({ kind: 'On or before', value: '12/01/2026' });
    expect(chipWords('groceries')).toEqual({ kind: 'Has', value: '“groceries”' });
  });
});
