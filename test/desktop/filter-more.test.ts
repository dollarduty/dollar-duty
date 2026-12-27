// A budget with targets has six filter chips, more than the names column holds: those that don't fit whole go into a
// More menu after the chips, as YNAB web's do, instead of being cut to nothing (BudgetFilter.tsx chipsShown). The first
// two always show (All and the chosen one, when only two fit), and the chosen filter always shows as a chip.
import { describe, expect, it } from 'vitest';
import { chipsShown } from '../../src/desktop/budget/BudgetFilter';
import type { FilterId } from '../../src/engine/budget/plan';

const order: FilterId[] = ['all', 'overspent', 'underfunded', 'overfunded', 'available', 'snoozed'];
const widths = [30, 80, 90, 85, 75, 70];
const GAP = 4;
const MORE = 30;

describe('the filter chips that fit', () => {
  it('are all of them, with no More, when they fit', () => {
    expect(chipsShown(order, widths, GAP, 1000, MORE, 'all')).toEqual({ shown: order, more: [] });
  });

  it('are as many as fit whole beside More, the rest in More', () => {
    // 30 + 4 + 80 + 4 + 90 = 208, + 4 + 30 for More = 242.
    expect(chipsShown(order, widths, GAP, 250, MORE, 'all')).toEqual({
      shown: ['all', 'overspent', 'underfunded'],
      more: ['overfunded', 'available', 'snoozed'],
    });
  });

  it('are never fewer than the first two', () => {
    expect(chipsShown(order, widths, GAP, 50, MORE, 'all')).toEqual({
      shown: ['all', 'overspent'],
      more: ['underfunded', 'overfunded', 'available', 'snoozed'],
    });
  });

  it('show the chosen one in the last place, when it would be in More', () => {
    expect(chipsShown(order, widths, GAP, 250, MORE, 'snoozed')).toEqual({
      shown: ['all', 'overspent', 'snoozed'],
      more: ['underfunded', 'overfunded', 'available'],
    });
  });

  it('are All and the chosen one when only two fit', () => {
    expect(chipsShown(order, widths, GAP, 50, MORE, 'underfunded')).toEqual({
      shown: ['all', 'underfunded'],
      more: ['overspent', 'overfunded', 'available', 'snoozed'],
    });
  });

  it('are the three a budget without targets has, untouched', () => {
    const three: FilterId[] = ['all', 'overspent', 'available'];
    expect(chipsShown(three, [30, 80, 75], GAP, 200, MORE, 'all')).toEqual({ shown: three, more: [] });
  });
});
