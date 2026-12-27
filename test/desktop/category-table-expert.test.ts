// The category table beside YNAB's, as an expert reviewing it found it (2026-11-29), and what changed:
// - overspent pills told cash from credit by colour alone; each now says it in words;
// - Uncategorized's yellow pill said "overspent on a credit card", which no category was; it now says what it is;
// - the inspector's month figures ignored a filter; under one they add up the categories it lists (selection.ts).
import { describe, expect, it } from 'vitest';
import { CASH_OVERSPENT_TIP, pillTip, UNCATEGORIZED_CREDIT_TIP } from '../../src/desktop/model/pill';
import { pickedTotals } from '../../src/desktop/model/selection';
import { currencyOf } from '../../src/engine/core/currency';
import { type Month, UNCATEGORIZED } from '../../src/engine/budget/model';

const usd = currencyOf('en_US', 'USD', 'en_US');

describe("an overspent pill's words", () => {
  it('says cash overspending in words, not by red alone', () => {
    expect(pillTip(usd, -100, false, false, undefined)).toEqual([CASH_OVERSPENT_TIP]);
  });
  it('says overspending owed on a card', () => {
    expect(pillTip(usd, -100, false, true, undefined)[0]).toMatch(/^Overspent on a credit card/);
  });
  it("says Uncategorized's card spending is uncategorized, not overspent", () => {
    expect(pillTip(usd, -35, false, true, undefined, true)).toEqual([UNCATEGORIZED_CREDIT_TIP]);
    expect(UNCATEGORIZED_CREDIT_TIP).not.toMatch(/overspent/i);
  });
  it("leaves YNAB4's kept overspending to its arrow's words", () => {
    expect(pillTip(usd, -100, true, false, undefined)).toEqual(['Overspending stays in this category next month']);
  });
  it('says nothing more for money there', () => {
    expect(pillTip(usd, 100, false, false, undefined)).toEqual([]);
  });
});

describe("the inspector's month figures under a filter", () => {
  const month = {
    month: '2026-11',
    categories: { a: [0, -100, -100], b: [40, -60, -20], c: [500, -10, 600], [UNCATEGORIZED]: [0, -35, -35] },
  } as unknown as Month;
  it("add up the categories listed, as YNAB's Overspent summary does", () => {
    expect(pickedTotals(month, [UNCATEGORIZED, 'a', 'b'], usd)).toEqual({
      budgeted: 40,
      activity: -195,
      available: -155,
      start: 0,
    });
  });
});
