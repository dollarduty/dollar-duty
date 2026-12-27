// When an Actual account was last reconciled (src/engine/import/actual-convert.ts). Actual keeps it as text, in
// milliseconds since 1970, and a damaged export can hold anything there: that must not cost the whole import.
import { describe, expect, it } from 'vitest';
import { type ActualBudget, actualToNynab, nynabToBudget } from '../../src/engine/import';

const TODAY = '2026-12-22';
const budget = (lastReconciled: string | null): ActualBudget => ({
  name: 'Made up',
  preferences: {
    budgetType: 'envelope',
    currencyCode: null,
    numberFormat: null,
    dateFormat: null,
    hideFraction: false,
  },
  accounts: [{ id: 'Bank', name: 'Bank', offBudget: false, closed: false, sortOrder: null, lastReconciled }],
  categoryGroups: [],
  categories: [],
  payees: [],
  transactions: [],
  budgeted: [],
  buffered: [],
  firstMonth: '2026-12',
  notes: {},
  schedules: [],
  unread: { rules: 0, templates: 0, payeeLocations: 0 },
});
const made = (lastReconciled: string | null) => actualToNynab(budget(lastReconciled), TODAY);
const reconciledAt = (lastReconciled: string | null) => made(lastReconciled).accounts[0].last_reconciled_at;
/** The day the budget made from it holds, which is what the register shows. */
const reconciledDay = (lastReconciled: string) =>
  [
    ...nynabToBudget(made(lastReconciled), { currencyLocale: 'en_US', dateLocale: 'en_US' }, TODAY).entities.values(),
  ].find((e) => e.entityType === 'account')?.lastReconciledDate;

describe('an Actual account’s last reconciliation', () => {
  it('keeps the moment Actual gives', () => {
    expect(reconciledAt('1795262400000')).toBe(new Date(1795262400000).toISOString());
    expect(reconciledDay('1795262400000')).toBe('2026-11-21');
  });

  it('is left out, and the rest imported, past what a date can hold', () => {
    expect(reconciledAt('8640000000000001')).toBeNull();
    expect(reconciledAt('1e300')).toBeNull();
    expect(made('1e300').accounts).toEqual(made(null).accounts);
  });

  // A year past 9999 prints as "+010000-…", which the import's one reader of it takes for no date.
  it('takes the last moment a date can hold, and makes no day of a year past 9999', () => {
    expect(reconciledAt('8640000000000000')).toBe('+275760-09-13T00:00:00.000Z');
    expect(reconciledDay('8640000000000000')).toBeNull();
    expect(reconciledDay('253402300800000')).toBeNull();
    expect(reconciledDay('253402300799999')).toBe('9999-12-31');
  });

  it.each([null, '', 'x', '0', '-5', 'Infinity'])('is left out for %j', (value) => {
    expect(reconciledAt(value)).toBeNull();
  });
});
