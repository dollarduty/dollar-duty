// The desktop Budget page in YNAB 4's layout: up to three months side by side unless fewer were chosen, and the month
// summary in the phone's own words and signs.
import { describe, expect, test } from 'vitest';
import { CATEGORY_WIDTH, FIGURE_MAX, FIGURE_MIN, figureWidth, monthCount, STRIP_MIN, stripWidth, tableMinWidth } from '../../src/desktop/model/budget-grid';
import { summaryLines, summaryPart } from '../../src/engine/budget/plan';
import { currencyOf } from '../../src/engine/core/currency';

const inr = currencyOf('hi_IN', null, 'en_IN');

describe('how many months the page shows at most', () => {
  test('one, until a person chooses more', () => {
    expect(monthCount(null)).toBe(1);
    expect(monthCount('')).toBe(1);
    expect(monthCount('nonsense')).toBe(1);
  });
  test('what was chosen, kept between visits, within 1 to 3', () => {
    expect(monthCount('1')).toBe(1);
    expect(monthCount('2')).toBe(2);
    expect(monthCount('0')).toBe(1);
    expect(monthCount('9')).toBe(3);
    expect(monthCount('2.5')).toBe(1);
  });
});

// Zoomed in (a laptop at 250% is about 600px wide), the page used to squeeze every part: the month strip's names ran
// into each other and the names column fell to 119px. Now the table keeps its least width and the page scrolls sideways.
describe('the budget table never squeezes below its least width', () => {
  test('the names column keeps its least width beside each month at its narrowest', () => {
    expect(tableMinWidth(2, FIGURE_MIN)).toBe(CATEGORY_WIDTH + 2 * 3 * FIGURE_MIN);
    expect(tableMinWidth(3, 140)).toBe(CATEGORY_WIDTH + 3 * 3 * 140);
  });
  // The strip runs over the whole table, the names too, so the twelve months need the table, not the figure columns,
  // to be STRIP_MIN wide.
  test('the table is never narrower than the strip', () => {
    for (const count of [1, 2, 3]) for (const figure of [FIGURE_MIN, FIGURE_MAX]) expect(tableMinWidth(count, figure)).toBeGreaterThanOrEqual(STRIP_MIN);
  });
  // One month at a small window used to hold each figure column at 212px for the strip's sake, while a ₹ figure needed
  // about 140px and the names beside them were cut short. The figure columns are now only as wide as their figures.
  test('one month at the narrowest is the strip wide, not three strip-sized figure columns', () => {
    expect(tableMinWidth(1, 140)).toBe(Math.max(STRIP_MIN, CATEGORY_WIDTH + 3 * 140));
    expect(tableMinWidth(1, 140)).toBeLessThan(CATEGORY_WIDTH + 3 * 212);
  });
});

// The months sat apart with page-coloured gaps, which looked broken up. Now the names and every month are one card: a
// month's edge is one solid line, the same as the names' own, and the room the gaps took goes to the figures.
describe('no gaps between months', () => {
  test('the months take only their figure columns', () => {
    expect(stripWidth(1, FIGURE_MAX)).toBe(Math.max(STRIP_MIN, 3 * FIGURE_MAX));
    expect(stripWidth(2, FIGURE_MAX)).toBe(2 * 3 * FIGURE_MAX);
  });
  test("one month's figure columns never take more than the room the names leave", () => {
    expect(figureWidth(CATEGORY_WIDTH + 3 * 130, 1)).toBeLessThanOrEqual(130);
  });
});

describe('the month summary, the same in both views', () => {
  const month = { month: '2026-01', notBudgetedLastMonth: -0.004, overspentLastMonth: 8.6, income: 540, budgeted: 1200 };
  test("YNAB4's four lines, labelled across a year boundary, with a zero that is no overbudgeting", () => {
    expect(summaryLines(month, inr).map((l) => l.label)).toEqual(['Not Budgeted in Dec', 'Overspent in Dec', 'Income for Jan', 'Budgeted in Jan']);
    expect(summaryLines({ ...month, notBudgetedLastMonth: -5 }, inr)[0].label).toBe('Overbudgeted in Dec');
  });
  test('each signed as it adds into Available to Budget', () => {
    expect(summaryLines(month, inr).map((l) => summaryPart(l.amount, inr))).toEqual(['₹0.00', '−₹8.60', '+₹540.00', '−₹1,200.00']);
  });
});

describe('the progress bars are one choice for phone and desktop', () => {
  test("the desktop names every key of the phone's Budget tab section, so its save keeps them", async () => {
    const { TAB_CHOICES } = await import('../../src/ui/tabs/budget/tab-choices');
    const { BUDGET_TAB } = await import('../../src/desktop/data/progress-bars');
    expect(BUDGET_TAB.name).toBe(TAB_CHOICES.name);
    expect(BUDGET_TAB.defaults).toEqual(TAB_CHOICES.defaults);
  });
});
