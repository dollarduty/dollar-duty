// The budget's category search, as an expert found it (2026-11-30): a search changed the group totals while the empty
// list said "no figure changes"; one Escape threw away what was typed and dropped the keyboard on the page; the footer
// blamed "your current view" for a search; the way back named a filter that wasn't on; nothing said how many matched;
// and nothing lit what matched. Each now as it should be.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { escapeStep, matchPieces, narrowedWords } from '../../src/desktop/model/category-search';

const ROOT = new URL('../..', import.meta.url).pathname;
const source = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8');

describe('Escape steps back one thing at a time', () => {
  it('shuts a drop-down first, then clears the text, then folds the field', () => {
    expect(escapeStep(true, 'g1', true)).toBe('close-list');
    expect(escapeStep(false, 'g1', true)).toBe('clear');
    expect(escapeStep(false, '', true)).toBe('fold');
  });
  it('a field that never folds (the register’s) does nothing once empty', () => {
    expect(escapeStep(false, '', false)).toBeNull();
  });
});

describe('the words under a cut-down list', () => {
  const overspent = { label: 'Overspent', detail: 'Available is below zero' };
  it('a search says what it matched, not "your current view"', () => {
    const w = narrowedWords(3, 'g1');
    expect(w.hint).toBe('Showing 3 categories matching “g1”.');
    expect(w.clear).toBe('Clear search');
    expect(w.say).toBe('3 categories matching “g1”');
  });
  it('one category is a category', () => {
    expect(narrowedWords(1, 'loan').hint).toBe('Showing 1 category matching “loan”.');
  });
  it('a filter alone names the filter, and the way back is all categories', () => {
    const w = narrowedWords(10, '', overspent);
    expect(w.hint).toBe('Showing 10 categories in Overspent.');
    expect(w.clear).toBe('Show all categories');
  });
  it('both name both', () => {
    const w = narrowedWords(2, 'car', overspent);
    expect(w.hint).toBe('Showing 2 categories matching “car” in Overspent.');
    expect(w.clear).toBe('Clear search and filter');
  });
  it('an empty search result names only the search, and says the truth: no figure changes', () => {
    const w = narrowedWords(0, 'zzq');
    expect(w.why).toBe('Nothing in the budget matches “zzq”. The search only chooses which categories are listed; no figure changes.');
    expect(w.clear).toBe('Clear search');
    expect(w.say).toBe('No categories match');
  });
});

describe('what matched is lit', () => {
  it('cuts the name where a term finds it, ignoring case', () => {
    expect(matchPieces('g1', 'G11 DD Loan')).toEqual([['G1', true], ['1 DD Loan', false]]);
  });
  it('lights every term', () => {
    expect(matchPieces('dd, loan', 'G11 DD Loan')).toEqual([['G11 ', false], ['DD', true], [' ', false], ['Loan', true]]);
  });
  it('a "Category:" pick lights nothing', () => {
    expect(matchPieces('Category: DD Targets: G11 DD Loan', 'G11 DD Loan')).toEqual([['G11 DD Loan', false]]);
  });
});

describe('the field', () => {
  it('a field with a drop-down is a combobox that names the row the arrows reach', () => {
    const box = source('src/desktop/ui/SearchBox.tsx');
    expect(box).toMatch(/role: 'combobox'/);
    expect(box).toMatch(/'aria-expanded': all\.length > 0/);
    expect(box).toMatch(/'aria-activedescendant'/);
  });
});
