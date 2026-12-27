// A category guessed for a payee that fills in none of its own (src/engine/budget/view/category-guess.ts), and how both
// screens fill it in marked Suggested: the phone's entry form and the desktop register's new row. Made-up names only.
import { describe, expect, it } from 'vitest';
import type { Category, CategoryGroup, Payee } from '../../src/engine/budget/model';
import { DESKTOP_AUTOFILL } from '../../src/engine/budget/changes';
import { guessCategory } from '../../src/engine/budget/view';
import { nameWords } from '../../src/engine/budget/view/category-guess';
import { currencyOf } from '../../src/engine/core/currency';
import { entryReducer, initialForm, type Lists } from '../../src/ui/sheets/entry/entry-form';
import { blankRow, pickPayee } from '../../src/desktop/model/register';

const cat = (id: string, name: string, group = 'Everyday', income = false): Category => ({ id, name, group, income });
const payee = (id: string, name: string, autoFillCategoryId: string | null, rules: Payee['rules'] = []): Payee => ({
  id,
  name,
  autoFillCategoryId,
  autoFillMemo: '',
  autoFillAmount: 0,
  rules,
  used: true,
});

const categories = [
  cat('GROC', 'Groceries'),
  cat('DINE', 'Dining Out'),
  cat('FUEL', 'Fuel'),
  cat('WATER', 'Water', 'Bills'),
  cat('RENT', 'Rent', 'Bills'),
  cat('PHONE', 'Cellphone', 'Bills'),
  cat('INC', 'Income for October', 'Income', true),
  cat('VISA', 'Visa Card', 'Pre-YNAB Debt'),
];
const groups = [{ id: 'D', name: 'Pre-YNAB Debt', debt: true, categories: [] }] as unknown as CategoryGroup[];
const payees = [
  payee('TJ', "Trader Joe's", 'GROC'),
  payee('SB', 'Starbucks', 'DINE', [{ id: 'R1', operator: 'Contains', operand: 'STARBUCKS' }]),
  payee('JOB', 'Acme Payroll', 'INC'),
  payee('S1', 'Shop 1', 'GROC'),
  payee('S2', 'Shop 2', 'RENT'),
];
const lists = { categories, payees, groups };

describe('guessCategory', () => {
  it('cleans a bank’s payee text down to the merchant’s words', () => {
    expect(nameWords("SQ *TRADER JOE'S #552")).toEqual(['trader', 'joes']);
    expect(nameWords('POS DEBIT Café Olé 1234')).toEqual(['cafe', 'ole']);
  });

  it('takes the category of a payee whose rename rule matches', () => {
    expect(guessCategory('STARBUCKS STORE 00123', lists)).toMatchObject({
      categoryId: 'DINE',
      why: 'rule',
      like: 'Starbucks',
    });
  });

  it('takes the category of a payee with a like name', () => {
    expect(guessCategory('TRADER JOES #552 PORTLAND', lists)).toMatchObject({
      categoryId: 'GROC',
      why: 'similar',
      like: "Trader Joe's",
    });
  });

  it('does not call payees alike on one general word, nor when they disagree', () => {
    // "Shop 1" and "Shop 2" share only "shop", and their categories differ anyway.
    expect(guessCategory('Shop 9', lists)).toBeNull();
  });

  it('finds a category named in the payee', () => {
    expect(guessCategory('City Water Dept', lists)).toMatchObject({ categoryId: 'WATER', why: 'name' });
    expect(guessCategory('Rent May', lists)).toMatchObject({ categoryId: 'RENT', why: 'name' });
  });

  it('knows common merchants, where the budget has a category for them', () => {
    expect(guessCategory('Kroger 0412', lists)).toMatchObject({ categoryId: 'GROC', why: 'keyword' });
    expect(guessCategory('Shell Oil 5521', lists)).toMatchObject({ categoryId: 'FUEL', why: 'keyword' });
    expect(guessCategory('Blue Bottle Coffee', lists)).toMatchObject({ categoryId: 'DINE', why: 'keyword' });
    expect(guessCategory('Verizon Wireless', lists)).toMatchObject({ categoryId: 'PHONE', why: 'keyword' });
    expect(guessCategory('Kroger 0412', { ...lists, categories: [cat('X', 'Household')] })).toBeNull();
  });

  it('does not take "shop" for groceries', () => {
    expect(guessCategory('Barber Shop', lists)).toBeNull();
    expect(guessCategory('Corner Coffee Shop', lists)).toMatchObject({ categoryId: 'DINE' });
  });

  it('never guesses income, a debt’s category, or a hidden one', () => {
    expect(guessCategory('Acme Payroll Dept', lists)).toBeNull();
    expect(guessCategory('Visa Payment', lists)).toBeNull();
    expect(guessCategory('Kroger', { ...lists, categories: categories.filter((c) => c.id !== 'GROC') })).toBeNull();
  });

  it('leaves the payee itself out', () => {
    expect(guessCategory('Starbucks', { ...lists, payees: [payee('SB', 'Starbucks', 'DINE')] }, 'SB')).toMatchObject({
      why: 'keyword',
    });
  });
});

const account = (id: string, onBudget: boolean) => ({
  id,
  name: id,
  onBudget,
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
});
const view = {
  ...lists,
  accounts: [account('CHK', true), account('HOUSE', false)],
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Lists;
const phonePick = (form: ReturnType<typeof initialForm>, name: string, id: string | null = null) =>
  entryReducer(form, { type: 'pickPayee', payee: { id, name }, lists: view, autofill: DESKTOP_AUTOFILL, fresh: true });

describe('the phone fills in a guess, marked Suggested', () => {
  const blank = () => initialForm(null, 'CHK', '2026-12-11');

  it('fills a new payee’s guess and marks it', () => {
    const f = phonePick(blank(), 'Kroger 0412');
    expect([f.categoryId, f.categoryGuess?.why]).toEqual(['GROC', 'keyword']);
  });

  it('leaves a payee’s own category unmarked', () => {
    const f = phonePick(blank(), "Trader Joe's", 'TJ');
    expect([f.categoryId, f.categoryGuess ?? null]).toEqual(['GROC', null]);
  });

  it('drops the mark once a category is picked, and keeps that pick over the next payee', () => {
    const picked = entryReducer(phonePick(blank(), 'Kroger 0412'), {
      type: 'pickCategory',
      categoryId: 'DINE',
      income: false,
    });
    expect([picked.categoryId, picked.categoryGuess]).toEqual(['DINE', null]);
    expect(phonePick(picked, 'Shell Oil').categoryId).toBe('DINE');
  });

  it('keeps a guess when another payee is picked, unless that payee has a category of its own', () => {
    const guessed = phonePick(blank(), 'Shell Oil');
    expect(phonePick(guessed, 'Kroger 0412')).toMatchObject({ categoryId: 'FUEL', categoryGuess: { why: 'keyword' } });
    expect(phonePick(guessed, 'Barber Shop').categoryId).toBe('FUEL');
    expect(phonePick(guessed, "Trader Joe's", 'TJ')).toMatchObject({ categoryId: 'GROC', categoryGuess: null });
  });

  it('guesses nothing off budget, for a transfer, or with the category box off', () => {
    expect(phonePick(initialForm(null, 'HOUSE', '2026-12-11'), 'Kroger').categoryId).toBe('');
    expect(phonePick({ ...blank(), kind: 'transfer' }, 'Kroger').categoryId).toBe('');
    const off = entryReducer(blank(), {
      type: 'pickPayee',
      payee: { id: null, name: 'Kroger' },
      lists: view,
      autofill: { ...DESKTOP_AUTOFILL, category: false },
      fresh: true,
    });
    expect(off.categoryId).toBe('');
  });
});

describe('the desktop row fills in the same guess', () => {
  const pick = (name: string, id: string | null = null, row = blankRow('CHK', '2026-12-11')) =>
    pickPayee(row, { payee: { id, name } }, view, DESKTOP_AUTOFILL);

  it('fills and marks a new payee’s guess, and leaves a payee’s own unmarked', () => {
    expect([pick('Kroger 0412').categoryId, pick('Kroger 0412').categoryGuess?.why]).toEqual(['GROC', 'keyword']);
    expect([pick("Trader Joe's", 'TJ').categoryId, pick("Trader Joe's", 'TJ').categoryGuess ?? null]).toEqual([
      'GROC',
      null,
    ]);
  });

  it('keeps its guess for the next payee unless that payee has its own, and never replaces a category the person chose', () => {
    expect(pick('Barber Shop', null, pick('Kroger 0412'))).toMatchObject({
      categoryId: 'GROC',
      categoryGuess: { why: 'keyword' },
    });
    expect(pick('Shell Oil', null, pick('Kroger 0412')).categoryId).toBe('GROC');
    expect(pick('Shop 2', 'S2', pick('Kroger 0412'))).toMatchObject({ categoryId: 'RENT', categoryGuess: null });
    expect(pickPayee(pick('Kroger 0412'), { transferTo: 'HOUSE' } as never, view, DESKTOP_AUTOFILL)).toMatchObject({
      categoryId: null,
      categoryGuess: null,
    });
    expect(pick('Kroger', null, { ...blankRow('CHK', '2026-12-11'), categoryId: 'RENT' }).categoryId).toBe('RENT');
    expect(pick('Kroger', null, blankRow('HOUSE', '2026-12-11')).categoryId).toBeNull();
  });
});
