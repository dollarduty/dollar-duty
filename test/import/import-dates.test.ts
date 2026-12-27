// The dates an import takes (src/engine/import/import-dates.ts): one mistyped year must not fill a budget with empty months
// or lose what was budgeted, whichever app it comes from. None of these may make a flood of months, before or after.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type ActualBudget,
  actualToNynab,
  ImportDateError,
  importSource,
  type NynabBudget,
  nynabToBudget,
  readImportFile,
} from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { budget as household } from './household';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-12-22';

async function actual(change: (src: ActualBudget) => void = () => {}): Promise<ActualBudget> {
  const bytes = readFileSync(new URL('../fixtures/actual/envelope.zip', import.meta.url));
  const { actual: src } = await readImportFile(new Uint8Array(bytes), 'export.zip');
  if (!src) throw new Error('The fixture is not read as an Actual export');
  change(src);
  return src;
}
function plan(change: (b: NynabBudget) => void): NynabBudget {
  const b = household();
  change(b);
  return b;
}
const fromActual = (src: ActualBudget) => nynabToBudget(actualToNynab(src, TODAY), FORMATS, TODAY);
function why(make: () => unknown): string {
  try {
    make();
  } catch (e) {
    expect(e).toBeInstanceOf(ImportDateError);
    return (e as Error).message;
  }
  throw new Error('It was imported');
}
const count = (made: ReturnType<typeof nynabToBudget>, type: string) =>
  [...made.entities.values()].filter((e) => e.entityType === type && (type === 'monthlyBudget' || e.budgeted)).length;

describe('an Actual export with a date out of reach', () => {
  const lastTo = (date: string) => (src: ActualBudget) => {
    const t = src.transactions[src.transactions.length - 1];
    t.date = date;
    if (src.firstMonth && date.slice(0, 7) < src.firstMonth) src.firstMonth = date.slice(0, 7);
  };

  it('is refused for one transaction, naming it and what to do', async () => {
    const src = await actual((s) => {
      lastTo('2206-12-05')(s);
      const t = s.transactions[s.transactions.length - 1];
      s.accounts.push({ ...s.accounts[0], id: 'jar', name: 'Jar' });
      s.payees.push({ id: 'baker', name: 'Baker' });
      Object.assign(t, { accountId: 'jar', payeeId: 'baker' });
    });
    expect(why(() => fromActual(src))).toBe(
      'A date in this budget is outside the years that can be imported, 1970 to 2031: the transaction of 2206-12-05 in Jar (Baker). The year may be mistyped. Correct it in Actual, then export the budget again and choose the new file.',
    );
  });

  it('is refused at either end, past four digits too', async () => {
    const src = await actual();
    // 9999-12 is followed by a month of five digits, which sorts before every other as text.
    for (const date of ['9999-12-05', '2032-01-01', '1969-12-31', '0026-12-05']) {
      const changed = structuredClone(src);
      lastTo(date)(changed);
      expect(
        why(() => fromActual(changed)),
        date,
      ).toContain(`the transaction of ${date} in `);
    }
  });

  it('is refused for money budgeted or held there, unless nothing was planned', async () => {
    const budgeted = await actual((s) => {
      Object.assign(s.budgeted[0], { month: '9999-12', amount: 5000 });
    });
    expect(why(() => fromActual(budgeted))).toContain('the budget of 9999-12 for ');
    const held = await actual((s) => void s.buffered.push({ month: '9999-12', buffered: 100 }));
    expect(why(() => fromActual(held))).toContain('the money held in 9999-12');
    const nothing = await actual((s) => void s.buffered.push({ month: '9999-12', buffered: 0 }));
    expect(fromActual(nothing).report.ok).toBe(true);
  });

  it('names five of many, and counts the rest', async () => {
    const src = await actual((s) => {
      for (const t of s.transactions.slice(0, 7)) t.date = '2206-12-05';
    });
    const words = why(() => fromActual(src));
    expect(words).toMatch(/^7 dates in this budget are outside/);
    expect(words.match(/the transaction of/g)).toHaveLength(5);
    expect(words).toContain('; and 2 more. ');
  });

  it('keeps every budgeted amount when only a deleted transaction, which nobody sees, is that early', async () => {
    const sound = fromActual(await actual());
    const made = fromActual(
      await actual((s) => {
        s.firstMonth = '0206-01';
      }),
    );
    expect(made.report.ok).toBe(true);
    expect(count(sound, 'monthlyCategoryBudget')).toBeGreaterThan(40);
    expect(count(made, 'monthlyCategoryBudget')).toBe(count(sound, 'monthlyCategoryBudget'));
  });

  it('comes in up to the limit at both ends, with every budgeted amount', async () => {
    const sound = fromActual(await actual());
    for (const date of ['2031-12-31', '1970-01-01']) {
      const made = fromActual(await actual(lastTo(date)));
      expect(made.report.problems, date).toEqual([]);
      expect(count(made, 'monthlyCategoryBudget'), date).toBe(count(sound, 'monthlyCategoryBudget'));
      expect(count(made, 'monthlyBudget'), date).toBeLessThan(800);
    }
  });
});

describe('an nYNAB plan with a date out of reach', () => {
  it('is refused on either app’s numbers, for a transaction or a month', () => {
    const transaction = plan((b) => {
      b.transactions[9].date = '2206-01-11';
    });
    const month = plan((b) => void b.months.push({ ...b.months[0], month: '2206-12-01' }));
    for (const rules of ['ynab4', 'nynab'] as const) {
      const convert = (b: NynabBudget) => () => nynabToBudget(b, FORMATS, TODAY, rules);
      expect(why(convert(transaction))).toBe(
        'A date in this budget is outside the years that can be imported, 1970 to 2031: the transaction of 2206-01-11 in Checking. The year may be mistyped. Correct it in YNAB, then import the budget again.',
      );
      expect(why(convert(month))).toContain('the budget of 2206-12.');
    }
  });

  it('is imported when that transaction is deleted', () => {
    const b = plan((x) => {
      const gone = x.transactions.find((t) => t.deleted);
      if (gone) gone.date = '2206-01-11';
    });
    expect(nynabToBudget(b, FORMATS, TODAY).report.ok).toBe(true);
  });

  it('writes nothing', async () => {
    const store = new MemoryIO();
    const origin = new Origin(store);
    const b = plan((x) => {
      x.transactions[9].date = '2206-01-11';
    });
    await expect(
      createBudget(origin.tab(store)).importBudget(importSource({ name: 'Household', budget: b, formats: FORMATS })),
    ).rejects.toThrow('2206-01-11');
    expect(store.files.size).toBe(0);
  });
});

describe('the import’s own check', () => {
  it('refuses a month whose budgeted amounts the budget made would not have', () => {
    const b = plan((x) => void x.months.push({ ...x.months[0], month: '2026-13-01' }));
    expect(nynabToBudget(b, FORMATS, TODAY).report).toMatchObject({
      ok: false,
      problems: ['What was budgeted wouldn’t come across in 1 month (2026-13).'],
    });
  });

  it('refuses another app’s budget with none of its months worked out', async () => {
    const b = actualToNynab(await actual(), TODAY);
    b.months = [];
    expect(nynabToBudget(b, FORMATS, TODAY).report).toMatchObject({
      ok: false,
      problems: ['None of the budget’s months would come out of Actual.'],
    });
  });
});
