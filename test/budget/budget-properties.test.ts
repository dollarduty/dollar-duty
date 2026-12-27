// Budget Properties: the budget's currency format and date format, as desktop's budget setup screen changes
// them (BudgetSetupScreenController.saveChanges). Only desktop's own cultures are written: desktop cannot open a budget
// with any other. The metadata entity is edited, never added or removed, and its other fields are left alone.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';
import {
  currencyOfFormats,
  roundingWarning,
  usualFormats,
  withCurrency,
  withDates,
  withNumbers,
  ynab4Note,
} from '../../src/engine/edit';

const base = (meta: Partial<Entity> = {}): Map<string, Entity> =>
  new Map(
    [
      {
        entityType: 'budgetMetaData',
        entityId: 'A2',
        entityVersion: 'A-1',
        currencyLocale: 'en_US',
        dateLocale: 'en_US',
        currencyISOSymbol: null,
        budgetType: 'Personal',
        strictBudget: 'TRUE',
        ...meta,
      },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'T',
        accountId: 'ACC',
        date: '2026-10-01',
        amount: -1234.56,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Cleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

describe('changing the budget’s formats', () => {
  it('writes the currency and date formats on the budget’s own metadata, as one change undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { budgetFormats: { currencyLocale: 'hi_IN', dateLocale: 'en_GB' } }, synced, ids());
    expect(out.done).toBe('formats-changed');
    expect(out.log.acts).toHaveLength(1);
    const after = fold(synced, out.log);
    const meta = after.entities.get('A2');
    expect([meta?.currencyLocale, meta?.dateLocale, meta?.budgetType, meta?.strictBudget]).toEqual([
      'hi_IN',
      'en_GB',
      'Personal',
      'TRUE',
    ]);
    // Nothing else is touched, and no metadata entity is added.
    expect([...after.changed.keys()]).toEqual(['A2']);
    expect([...after.entities.values()].filter((e) => e.entityType === 'budgetMetaData')).toHaveLength(1);

    const back = toggle(out.log, out.entry, synced, ids());
    expect(back?.refused).toBeUndefined();
    const undone = fold(synced, back!.log).entities.get('A2');
    expect([undone?.currencyLocale, undone?.dateLocale]).toEqual(['en_US', 'en_US']);
  });

  it('shows amounts and dates in the new formats, the amounts themselves unchanged', () => {
    const synced = base();
    const out = record(emptyLog(), { budgetFormats: { currencyLocale: 'de_DE', dateLocale: 'de_DE' } }, synced, ids());
    const view = readBudget(synced, out.log, {}, '2026-10');
    expect(view.accounts[0].transactions[0].amount).toBe(-1234.56);
    expect([view.currency.locale, view.currency.dateLocale]).toEqual(['de_DE', 'de_DE']);
    expect(view.currency.format(1234.56)).toContain('1.234,56');
  });

  it('writes nothing for a format desktop doesn’t have, since desktop could not open the budget', () => {
    const synced = base();
    for (const f of [
      { currencyLocale: 'en_IN', dateLocale: 'en_US' },
      { currencyLocale: 'xx_XX', dateLocale: 'en_US' },
      { currencyLocale: 'en_US', dateLocale: 'en_IN' },
      { currencyLocale: '', dateLocale: 'en_US' },
    ]) {
      const out = record(emptyLog(), { budgetFormats: f }, synced, ids());
      expect([f, out.done, out.log.acts.length]).toEqual([f, null, 0]);
    }
  });

  it('writes nothing when the formats are already these', () => {
    expect(
      record(emptyLog(), { budgetFormats: { currencyLocale: 'en_US', dateLocale: 'en_US' } }, base(), ids()).done,
    ).toBe(null);
  });

  it('keeps desktop’s legacy currency code while it names the currency, and drops it with a change of currency', () => {
    const synced = base({ currencyISOSymbol: 'USD' });
    const dates = fold(
      synced,
      record(emptyLog(), { budgetFormats: { currencyLocale: 'en_US', dateLocale: 'en_GB' } }, synced, ids()).log,
    ).entities.get('A2');
    expect(dates?.currencyISOSymbol).toBe('USD');
    const out = record(emptyLog(), { budgetFormats: { currencyLocale: 'en_GB', dateLocale: 'en_US' } }, synced, ids());
    expect(fold(synced, out.log).entities.get('A2')?.currencyISOSymbol).toBe(null);
    expect(readBudget(synced, out.log, {}, '2026-10').currency.code).toBe('GBP');
    // Undone, the code comes back with the currency.
    const back = toggle(out.log, out.entry, synced, ids());
    expect(fold(synced, back!.log).entities.get('A2')?.currencyISOSymbol).toBe('USD');
  });

  it('undone after desktop changed the formats, leaves desktop’s', () => {
    const synced = base();
    const out = record(emptyLog(), { budgetFormats: { currencyLocale: 'hi_IN', dateLocale: 'en_US' } }, synced, ids());
    const desktop = new Map(synced);
    desktop.set('A2', { ...(synced.get('A2') as Entity), currencyLocale: 'fr_FR', entityVersion: 'B-1' });
    // Not yet sent, it is the newest change, as any field's is.
    expect(fold(desktop, out.log).entities.get('A2')?.currencyLocale).toBe('hi_IN');
    const back = toggle(out.log, out.entry, desktop, ids());
    expect(fold(desktop, back?.log ?? out.log).entities.get('A2')?.currencyLocale).toBe('fr_FR');
  });
});

describe('the choices both views offer', () => {
  const us = usualFormats({ currencyLocale: 'en_US', dateLocale: 'en_GB' });
  const saved = (f: { currencyLocale: string; dateLocale: string }) => [f.currencyLocale, f.dateLocale];

  it('a new currency takes its usual format: the device’s own, then its date format’s, else its main one', () => {
    expect(withCurrency(us, 'GBP', 'en-US')).toEqual({
      currencyLocale: 'en_GB',
      dateLocale: 'en_GB',
      look: { number: '123,456.78', placement: 'before' },
    });
    expect(withCurrency(us, 'EUR', 'fr-FR')).toEqual({
      currencyLocale: 'fr_FR',
      dateLocale: 'en_GB',
      look: { number: '123 456,78', placement: 'after' },
    });
    expect(withCurrency(us, 'EUR', 'en-US')).toEqual({
      currencyLocale: 'de_DE',
      dateLocale: 'en_GB',
      look: { number: '123.456,78', placement: 'after' },
    });
    expect(withCurrency(us, 'INR', 'en-IN').look).toEqual({ number: '1,23,456.78', placement: 'before' });
    expect(withCurrency(us, 'XXX', 'en-US')).toBe(us);
    expect(currencyOfFormats({ currencyLocale: 'hi_IN' })).toBe('INR');
  });

  it('a number format is saved in YNAB4’s nearest culture, the budget’s own while none is nearer', () => {
    expect(saved(withNumbers(us, { number: '123.456,78' }, 'en-US'))).toEqual(['es_EC', 'en_GB']);
    expect(saved(withNumbers(us, { placement: 'after' }, 'en-US'))).toEqual(['en_US', 'en_GB']);
    expect(saved(withNumbers(us, { placement: 'hidden' }, 'en-US'))).toEqual(['en_US', 'en_GB']);
    const inr = usualFormats({ currencyLocale: 'hi_IN', dateLocale: 'hi_IN' });
    expect(withNumbers(inr, { number: '123.456,78' }, 'en-IN')).toEqual({
      ...inr,
      look: { number: '123.456,78', placement: 'before' },
    });
  });

  it('a date format keeps the culture that writes it already, else takes one near', () => {
    expect(withDates(us, 'DD/MM/YYYY', 'en-US').dateLocale).toBe('en_GB');
    expect(withDates(us, 'MM/DD/YYYY', 'en-US').dateLocale).toBe('en_US');
    expect(withDates(us, 'DD.MM.YYYY', 'de-AT').dateLocale).toBe('de_AT');
    expect(withDates(us, 'YYYY-MM-DD', 'en-US').dateLocale).toBe('sv_SE');
  });

  it('says what YNAB4 shows only when that is not what was chosen', () => {
    expect(ynab4Note(us)).toBe(null);
    expect(ynab4Note(withNumbers(us, { number: '123.456,78' }, 'en-US'))).toBe(null);
    expect(ynab4Note(withNumbers(us, { placement: 'after' }, 'en-US'))).toContain('\u2068$123,456.78\u2069');
    expect(ynab4Note(usualFormats({ currencyLocale: 'hi_IN', dateLocale: 'hi_IN' }))).toBe(null);
  });

  it('asks first only when the new currency has fewer decimal places', () => {
    expect(roundingWarning(us, withCurrency(us, 'JPY', 'en-US'))).toBe(
      'Japanese Yen has no decimal places. Amounts aren’t converted, and YNAB4 on your computer rounds each one to a whole number.',
    );
    expect(roundingWarning(us, withCurrency(us, 'EUR', 'en-US'))).toBe(null);
    expect(roundingWarning(withCurrency(us, 'JPY', 'en-US'), us)).toBe(null);
  });
});
