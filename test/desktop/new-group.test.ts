// The new group's and new category's field: one is added only on purpose, a name typed is never lost, and a name the
// budget won't take says why before anything is sent. The menu bar has Add group too.
import { describe, expect, test } from 'vitest';
import {
  addedOne,
  newNameAfterAdd,
  newNameCheck,
  newNameOnLeave,
  takesCategories,
} from '../../src/desktop/model/new-group';
import { budgetWords } from '../../src/desktop/model/menubar';

const groups = ['Bills', 'Pre-YNAB Debt', 'Needs'];

describe('leaving the field', () => {
  test('with a name typed, it stays open: a click elsewhere neither adds nor loses the name', () => {
    expect(newNameOnLeave('Travel')).toBe('stay');
  });
  test('empty, or only spaces, it closes', () => {
    expect(newNameOnLeave('')).toBe('close');
    expect(newNameOnLeave('   ')).toBe('close');
  });
});

describe('what Add lets through for a group', () => {
  test('a new name, trimmed', () => {
    expect(newNameCheck('group', '  Travel ', groups)).toEqual({ ready: true, problem: null });
  });
  test('nothing typed: Add is off, and nothing is said', () => {
    expect(newNameCheck('group', '  ', groups)).toEqual({ ready: false, problem: null });
  });
  test('a name already used, in any case, says so', () => {
    expect(newNameCheck('group', 'bills', groups)).toEqual({
      ready: false,
      problem: 'There’s already a group called “bills”',
    });
  });
  test('a name YNAB4 reserves or can’t store says why, in the word "group"', () => {
    expect(newNameCheck('group', 'Income', groups)).toEqual({ ready: false, problem: 'That name is reserved' });
    expect(newNameCheck('group', 'A:B', groups).problem).toBe('A group name can’t contain “:” or “`”');
  });
});

describe('what Add lets through for a category', () => {
  test('a name its group already has says so, naming the group; another group’s name is fine', () => {
    expect(newNameCheck('category', 'rent', ['Rent', 'Water'], 'Bills')).toEqual({
      ready: false,
      problem: 'There’s already a category called “rent” in Bills',
    });
    expect(newNameCheck('category', 'Bills', ['Rent'], 'Bills')).toEqual({ ready: true, problem: null });
  });
  test('a category may be called Income: only groups have reserved names', () => {
    expect(newNameCheck('category', 'Income', [], 'Bills')).toEqual({ ready: true, problem: null });
    expect(newNameCheck('category', 'A`B', [], 'Bills').problem).toBe('A category name can’t contain “:” or “`”');
  });
});

describe('after an add', () => {
  test('the one new row is found, so the page can show where it went', () => {
    expect(addedOne(['a', 'b'], ['n', 'a', 'b'])).toBe('n');
  });
  test('nothing new, or a sync bringing several, finds none', () => {
    expect(addedOne(['a', 'b'], ['a', 'b'])).toBeNull();
    expect(addedOne(['a'], ['x', 'y', 'a'])).toBeNull();
  });
});

describe('after Add or Enter', () => {
  test('a category’s field closes: one Add makes one category, and doesn’t open a field for another', () => {
    expect(newNameAfterAdd('category', true)).toBe('close');
  });
  test('a group’s field closes, so the new group can be shown where it went', () => {
    expect(newNameAfterAdd('group', true)).toBe('close');
  });
  test('a name the budget didn’t save stays in the field, for either', () => {
    expect(newNameAfterAdd('category', false)).toBe('keep');
    expect(newNameAfterAdd('group', false)).toBe('keep');
  });
  test('a name just added is taken, so typing it again says so', () => {
    expect(newNameCheck('category', 'Rent', ['Water', 'Rent'], 'Bills').problem).toBe(
      'There’s already a category called “Rent” in Bills',
    );
  });
});

describe('Add category on a group', () => {
  test('a group of the budget’s own takes one; Pre-YNAB Debt, whose categories are its accounts, doesn’t', () => {
    expect(takesCategories({ debt: false })).toBe(true);
    expect(takesCategories({ debt: true })).toBe(false);
  });
  test('the menu’s words end in "…" as Add group’s do, and the ⊕ names the group it adds to', () => {
    expect(budgetWords.addCategory).toBe('Add category…');
    expect(budgetWords.addCategoryTo('Bills')).toBe('Add category to Bills');
  });
});
