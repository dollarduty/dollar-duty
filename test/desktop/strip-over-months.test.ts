// The month strip sits over the months only, from the first month's panel to the last's, at every width, so it reads as
// theirs; the space over the names stays empty and the Categories corner keeps its place. What it lists is in
// strip-every-month.test.ts.
import { describe, expect, test } from 'vitest';
import { CATEGORY_WIDTH, FIGURE_MAX, FIGURE_MIN, STRIP_MIN, stripWidth, tableMinWidth } from '../../src/desktop/model/budget-grid';

describe('the month strip over the months', () => {
  test('is as wide as the months, from the first to the last', () => {
    expect(stripWidth(3, 140)).toBe(3 * (3 * 140));
    expect(stripWidth(2, FIGURE_MAX)).toBe(2 * (3 * FIGURE_MAX));
  });
  // The screenshot that asked for this: one month, and the strip reached back over the Categories corner.
  test('never reaches over the names, one month at the narrowest included', () => {
    // figureWidth never gives one month less than the strip's least (STRIP_MIN / 3 a column).
    expect(stripWidth(1, STRIP_MIN / 3)).toBe(STRIP_MIN);
    for (const count of [1, 2, 3]) for (const figure of [STRIP_MIN / 3, 140, FIGURE_MAX]) expect(stripWidth(count, figure)).toBeLessThanOrEqual(tableMinWidth(count, figure) - CATEGORY_WIDTH);
  });
  test('one month at its narrowest still has the strip its least width', () => {
    expect(stripWidth(1, FIGURE_MIN)).toBeGreaterThanOrEqual(STRIP_MIN);
  });
});
