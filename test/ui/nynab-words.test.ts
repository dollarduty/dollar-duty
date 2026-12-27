// What a month's header and hero call its money, by the budget's rules: new YNAB says "All Money Assigned" when Ready to
// Assign is exactly zero, and YNAB 4 keeps "Available to Budget". Zero is judged by the currency's own zero (balanceKind),
// so a sub-cent amount that reads as zero gets the same words. Below zero and above zero keep toBudgetWord's words.
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { balanceKind } from '../../src/engine/budget/model';
import { MONEY_WORDS, toBudgetHeading, toBudgetWord } from '../../src/engine/budget/model/money-words';

const currency = currencyOf('en_US', 'USD', 'en_US');

describe('the words for a month’s money', () => {
  it('names a zero Ready to Assign on nYNAB’s rules as All Money Assigned', () => {
    expect(MONEY_WORDS.nynab.allAssigned).toBe('All Money Assigned');
    expect(toBudgetHeading('nynab', 'zero')).toBe('All Money Assigned');
  });

  it('keeps YNAB4’s words for a zero month', () => {
    expect(MONEY_WORDS.ynab4.allAssigned).toBe('Available to Budget');
    expect(toBudgetHeading('ynab4', 'zero')).toBe('Available to Budget');
    expect(toBudgetHeading(undefined, 'zero')).toBe('Available to Budget');
  });

  it('keeps the plain words above and below zero, on both rules', () => {
    expect(toBudgetHeading('nynab', 'pos')).toBe('Ready to Assign');
    expect(toBudgetHeading('nynab', 'neg')).toBe('Ready to Assign');
    expect(toBudgetHeading('ynab4', 'pos')).toBe('Available to Budget');
    expect(toBudgetHeading('ynab4', 'neg')).toBe('Overbudgeted');
  });

  it('leaves toBudgetWord as it was', () => {
    expect(toBudgetWord('nynab', false)).toBe('Ready to Assign');
    expect(toBudgetWord('nynab', true)).toBe('Ready to Assign');
    expect(toBudgetWord('ynab4', false)).toBe('Available to Budget');
    expect(toBudgetWord('ynab4', true)).toBe('Overbudgeted');
  });

  it('judges zero by the currency, so a sub-cent amount that reads as $0.00 is All Money Assigned', () => {
    expect(toBudgetHeading('nynab', balanceKind(currency, 0.004))).toBe('All Money Assigned');
    expect(toBudgetHeading('nynab', balanceKind(currency, 0.01))).toBe('Ready to Assign');
    expect(toBudgetHeading('nynab', balanceKind(currency, -0.01))).toBe('Ready to Assign');
  });
});
