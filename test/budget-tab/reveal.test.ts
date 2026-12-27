// A row tapped for the number pad (src/ui/tabs/budget/reveal.ts) scrolls only as far as it needs, as YNAB's Plan does.
import { describe, expect, it } from 'vitest';
import { clearBelow, revealBy } from '../../src/ui/tabs/budget/reveal';

describe('scrolling a tapped row clear of the number pad', () => {
  // The space between the bars (bottom at 170) and the pad (top at 440).
  it('leaves a row already in view where it is', () => {
    expect(revealBy({ top: 250, bottom: 300 }, 170, 440)).toBe(0);
  });
  it('lifts a row under the pad to sit flush on it, not to the middle', () => {
    // Flush: a gap would show a sliver of the next row or group header between the row and the pad.
    expect(revealBy({ top: 620, bottom: 709 }, 170, 440)).toBe(709 - 440);
  });
  it('leaves a row that ends just above the pad where it is', () => {
    expect(revealBy({ top: 350, bottom: 436 }, 170, 440)).toBe(0);
  });
  it('brings a row under the bars down just below them', () => {
    expect(revealBy({ top: 120, bottom: 170 }, 170, 440)).toBe(-58);
  });
  it('keeps the top of a row taller than the space in view', () => {
    expect(revealBy({ top: 500, bottom: 900 }, 170, 440)).toBe(500 - 170 - 8);
  });
});

describe('where the space for a tapped row starts', () => {
  it('is below where the group header pins, not where it is now', () => {
    // Bars end at 108; the header (48 tall) sits at 400 now but pins at 108, so the row only has to clear 156.
    expect(clearBelow([46, 108], { height: 48, pinsAt: 108 })).toBe(156);
  });
  it('lifts a row low on the screen all the way above the pad once its header pins', () => {
    // Before, the header's current bottom (448) capped the lift at 614 - 448 - 8 = 158 px, short of the 256 px needed.
    expect(revealBy({ top: 614, bottom: 703 }, clearBelow([46, 108], { height: 48, pinsAt: 108 }), 447)).toBe(
      703 - 447,
    );
  });
  it('is below the bars alone without a header', () => {
    expect(clearBelow([46, 108])).toBe(108);
  });
});
