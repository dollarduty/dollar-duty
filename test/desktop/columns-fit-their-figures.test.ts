// 2026-11-30: the Budgeted column held 49px for icons that show only on hover, took Activity's width, and shared out the
// spare room evenly, so a ₹0.00 sat in a column twice its size. 2026-12-16: the columns' width no longer comes from the
// figures at all (fixed-figure-columns.test.ts); what is left here is how the months share the table.
import { describe, expect, test } from 'vitest';
import { ASSIGNED_LEAD, columnWidths, FIGURE_MIN, monthsShare, MONTHS_SHARE, tableMinWidth } from '../../src/desktop/model/budget-grid';

describe('the months share the table', () => {
  // 2026-12-04: the chevron's 24px alone let the clock lie over a figure as wide as its column (clock-clears-figure.test.ts).
  // Its glyph's room is all it takes, not its 24px target: nothing near the 49px that left the column mostly empty.
  test('the chevron and the clock’s glyph are room enough', () => {
    expect(ASSIGNED_LEAD).toBeLessThanOrEqual(34);
  });

  // 2026-12-05: each column at its own floor left Budgeted 114px, Activity 106px, Available 140px; now all three are one width.
  test('the three columns are one width, whatever their figures', () => {
    expect(columnWidths(150)).toEqual([150, 150, 150]);
  });

  test('the months share the table: more months, more of it, one month as YNAB lays it out', () => {
    expect(monthsShare(1)).toBe(MONTHS_SHARE);
    expect(monthsShare(2)).toBeGreaterThan(monthsShare(1));
    expect(monthsShare(3)).toBeGreaterThan(monthsShare(2));
    expect(monthsShare(3)).toBeLessThan(1);
  });

  test('three months take nine columns beside the names', () => {
    expect(tableMinWidth(3, 128, 200)).toBe(200 + 9 * 128);
    expect(FIGURE_MIN).toBeLessThan(124);
  });
});
