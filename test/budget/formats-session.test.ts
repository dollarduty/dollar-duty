// A number format YNAB 4 hasn't got (engine/sync/entries-file.ts): kept beside the budget for every device, never in YNAB
// 4's own files, whose culture stays one it can open; and gone, with no harm, when the currency is changed back or in YNAB 4.
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { createBudget } from '../support/one-budget';
import { MemoryIO } from '../../src/engine/sync';
import { Origin } from '../support/origin';

function device(store: MemoryIO) {
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, formats: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  return { io, origin, budget: createBudget(origin.tab(io)) };
}
const US = { type: 'Personal' as const, currencyLocale: 'en_US', dateLocale: 'en_US' };
const COMMA_AFTER = { number: '123.456,78', placement: 'after' } as const;
const files = (store: MemoryIO) => [...store.files.keys()].filter((f) => f.includes('dollar-duty.formats.'));

describe('a number format of Dollar Duty’s own', () => {
  it('is made with the budget and reaches another device', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    const path = await budget.create({ name: 'Home', ...US, currencyLocale: 'es_EC', look: COMMA_AFTER });
    await budget.open(path);
    expect(budget.view().currency.format(1234.5)).toBe('1.234,50$');
    const other = device(store).budget;
    await other.open(path);
    expect([other.view().currency.format(1234.5), other.view().currency.locale]).toEqual(['1.234,50$', 'es_EC']);
  });

  it('writes no file of its own when YNAB4 writes money the same way', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    await budget.create({ name: 'Home', ...US, look: { number: '123,456.78', placement: 'before' } });
    expect(files(store)).toEqual([]);
  });

  it('is changed in Settings, and undoing the currency’s change brings the format before back', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    let entry = '';
    budget.receipts((r) => {
      if (r.kind === 'recorded') entry = r.entry;
    });
    const path = await budget.create({ name: 'Home', ...US });
    await budget.open(path);
    await budget.opened().setFormats({
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
      look: { number: '123 456.78', placement: 'hidden' },
    });
    expect(budget.view().currency.format(1234.5)).toBe('1\u00A0234.50');
    await budget.opened().setFormats({ currencyLocale: 'es_EC', dateLocale: 'de_DE', look: COMMA_AFTER });
    expect([budget.view().currency.format(1234.5), budget.view().currency.dateLocale]).toEqual(['1.234,50$', 'de_DE']);
    budget.undoOrRedo(entry);
    expect([budget.view().currency.format(1234.5), budget.view().currency.dateLocale]).toEqual([
      '1\u00A0234.50',
      'en_US',
    ]);
    // Back to the usual: the entry is removed, for every device.
    await budget.opened().setFormats({
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
      look: { number: '123,456.78', placement: 'before' },
    });
    expect(budget.view().currency.format(1234.5)).toBe('$1,234.50');
    expect(files(store)).toHaveLength(1);
  });

  it('offline, takes a format YNAB4 has and refuses one it hasn’t, changing nothing', async () => {
    const store = new MemoryIO();
    const { budget, origin } = device(store);
    const path = await budget.create({ name: 'Home', ...US });
    await budget.open(path);
    origin.online = false;
    await expect(
      budget.opened().setFormats({ currencyLocale: 'es_EC', dateLocale: 'en_US', look: COMMA_AFTER }),
    ).rejects.toThrow('needs a connection');
    expect(budget.view().currency.locale).toBe('en_US');
    await budget.opened().setFormats({
      currencyLocale: 'es_EC',
      dateLocale: 'en_US',
      look: { number: '123.456,78', placement: 'before' },
    });
    expect(budget.view().currency.format(1234.5)).toBe('$1.234,50');
  });

  it('refuses a culture YNAB4 can’t open', async () => {
    const { budget } = device(new MemoryIO());
    const path = await budget.create({ name: 'Home', ...US });
    await budget.open(path);
    await expect(
      budget.opened().setFormats({ currencyLocale: 'en_IN', dateLocale: 'en_US', look: COMMA_AFTER }),
    ).rejects.toThrow('YNAB4 has no currency format');
  });
});
