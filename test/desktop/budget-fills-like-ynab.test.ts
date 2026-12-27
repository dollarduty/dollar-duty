// One month stopped at 1200px, leaving the rest of a wide window empty. YNAB's table always reaches its inspector, and
// its three figure columns stay about 45% of the table at every width (measured 2026-11-27: 149px of 990, 239px of 1590).
import { describe, expect, test } from 'vitest';
import {
  CATEGORY_WIDTH,
  FIGURE_MIN,
  figureWidth,
  MONTHS_SHARE,
  STRIP_MIN,
  tableMinWidth,
} from '../../src/desktop/model/budget-grid';

describe('one month fills a wide page as YNAB does', () => {
  test("the figure columns are YNAB's share of the table", () => {
    expect(figureWidth(990, 1)).toBe(148); // YNAB's 149px at 990
    expect(figureWidth(1590, 1)).toBe(238);
    expect(figureWidth(2400, 1)).toBe(360);
  });
  test('the names take the rest, so the table is as wide as the page', () => {
    for (const width of [1200, 1600, 2400]) {
      const figure = figureWidth(width, 1);
      expect(width - 3 * figure).toBeGreaterThan(tableMinWidth(1, figure) - 3 * figure);
      expect((3 * figure) / width).toBeCloseTo(MONTHS_SHARE, 2);
    }
  });
  test('more months share the same room and never go under the names column or a whole figure', () => {
    for (const width of [900, 1600, 2400])
      for (const count of [2, 3]) {
        const figure = figureWidth(width, count);
        expect(figure).toBeGreaterThanOrEqual(FIGURE_MIN);
        if (width >= CATEGORY_WIDTH + count * 3 * FIGURE_MIN)
          expect(CATEGORY_WIDTH + count * 3 * figure).toBeLessThanOrEqual(width);
      }
  });
  // 2026-11-29: at 692px the columns were 152px each and the names 236px, cutting "G11 DD Loan" to "G11 DD L…".
  test('a narrow page keeps the figures at their least and gives the names the room', () => {
    // One month's columns are never under the strip's least (STRIP_MIN / 3), whatever FIGURE_MIN is.
    expect(figureWidth(800, 1)).toBe(STRIP_MIN / 3);
    expect(figureWidth(692, 1)).toBe(STRIP_MIN / 3);
    expect(692 - 3 * figureWidth(692, 1)).toBeGreaterThanOrEqual(0.45 * 692);
    expect(figureWidth(CATEGORY_WIDTH + 3 * 130, 1)).toBe(STRIP_MIN / 3);
  });
});
