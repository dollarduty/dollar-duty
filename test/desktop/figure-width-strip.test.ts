// Narrower than the strip, the table stays STRIP_MIN wide, so the figure columns must stay as wide as that table gives
// them: else the names column takes what they give up and grows again as the window narrows.
import { describe, expect, test } from 'vitest';
import { CATEGORY_WIDTH, figureWidth, STRIP_MIN, tableMinWidth } from '../../src/desktop/model/budget-grid';

const namesAt = (width: number) => Math.max(width, tableMinWidth(1, figureWidth(width, 1))) - 3 * figureWidth(width, 1);

describe('the names column as the window narrows past the strip', () => {
  // Whole-pixel columns that are a share of the width step down a pixel at a time, so the names may gain 2px at a step.
  test('never grows as the width shrinks, beyond a step of rounding', () => {
    let last = Infinity;
    for (let w = 900; w >= 500; w--) {
      const names = namesAt(w);
      expect(names).toBeGreaterThanOrEqual(CATEGORY_WIDTH);
      expect(names).toBeLessThanOrEqual(Math.max(last + 2, CATEGORY_WIDTH + 2));
      last = names;
    }
  });

  test('keeps the figure columns as wide below the strip as at it', () => {
    expect(figureWidth(STRIP_MIN - 100, 1)).toBe(figureWidth(STRIP_MIN, 1));
  });
});
