// The corner gives the filter chips two lines (the search sits above, beside the month strip): the chips wrap as a line
// fills, and only those that don't fit whole in both lines, with More after them, go into More (BudgetFilter.tsx chipsShown).
import { describe, expect, it } from 'vitest';
import { chipsShown } from '../../src/desktop/budget/BudgetFilter';
import type { FilterId } from '../../src/engine/budget/plan';

const order: FilterId[] = ['all', 'overspent', 'underfunded', 'overfunded', 'available', 'snoozed'];
const widths = [30, 80, 90, 85, 75, 70];
const GAP = 4;
const MORE = 30;

describe('the filter chips in two lines', () => {
  it('are all of them when they fit in two lines but not one', () => {
    // Line one: 30 + 4 + 80 + 4 + 90 = 208 (85 more would pass 250); line two: 85 + 4 + 75 + 4 + 70 = 238.
    expect(chipsShown(order, widths, GAP, 250, MORE, 'all', 2)).toEqual({ shown: order, more: [] });
  });

  it('keep room for More at the end of the second line', () => {
    // Line one: All, Overspent, Underfunded (208); line two: Overfunded, Available and More (198); Snoozed would pass 220.
    expect(chipsShown(order, widths, GAP, 220, MORE, 'all', 2)).toEqual({
      shown: ['all', 'overspent', 'underfunded', 'overfunded', 'available'],
      more: ['snoozed'],
    });
  });

  it('show the chosen one in the last place, when it would be in More', () => {
    expect(chipsShown(order, widths, GAP, 220, MORE, 'snoozed', 2)).toEqual({
      shown: ['all', 'overspent', 'underfunded', 'overfunded', 'snoozed'],
      more: ['available'],
    });
  });

  it('are as they were on one line when given one', () => {
    expect(chipsShown(order, widths, GAP, 250, MORE, 'all', 1)).toEqual({
      shown: ['all', 'overspent', 'underfunded'],
      more: ['overfunded', 'available', 'snoozed'],
    });
  });
});
