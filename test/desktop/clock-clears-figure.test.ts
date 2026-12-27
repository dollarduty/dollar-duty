// 2026-12-04: an Assigned figure as wide as its column (₹9,87,65,432.10 at 1000px) had the Recent Moves clock over its
// "₹" on hover: the clock's glyph ended at 326px, the figure began at 322.5px. The column's floor held the chevron only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as grid from '../../src/desktop/model/budget-grid';

/** Where a figure in an Assigned column at its floor starts, from the cell's content edge: its own 5px box, then the lead. */
const figureStart = (lead: number) => 5 + lead;

describe('the Recent Moves clock never lies over an Assigned figure', () => {
  it('the column keeps the clock’s glyph and a gap clear of the figure', () => {
    const { MOVES_MARK_START, MOVES_GLYPH_PAD, MOVES_GLYPH, MOVES_GAP, ASSIGNED_LEAD } = grid as unknown as Record<string, number>;
    expect(MOVES_GLYPH).toBeGreaterThan(0);
    const glyphEnd = (MOVES_MARK_START as number) + (MOVES_GLYPH_PAD as number) + (MOVES_GLYPH as number);
    expect(figureStart(ASSIGNED_LEAD as number)).toBeGreaterThanOrEqual(glyphEnd + (MOVES_GAP as number));
    expect(MOVES_GAP).toBeGreaterThanOrEqual(2);
  });
  it('the clock is drawn from those same numbers', () => {
    const text = readFileSync(`${process.cwd()}/src/desktop/budget/RecentMoves.tsx`, 'utf8');
    expect(text).toMatch(/insetInlineStart: MOVES_MARK_START/);
    expect(text).toMatch(/paddingInlineStart: MOVES_GLYPH_PAD/);
    expect(text).toMatch(/name="history" size=\{MOVES_GLYPH\}/);
  });
});
