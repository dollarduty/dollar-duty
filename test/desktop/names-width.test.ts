// The names column is at least wide enough for the filter's first two chips whole, at any text size: its least width
// grows past CATEGORY_WIDTH only when the chips need it, and the months and figure columns make room for that width.
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { actionsLeast, CATEGORY_WIDTH, CORNER_INSET, figureWidth, FIGURE_MIN, NAMES_ROOMY, NAMES_SHARE, namesRoom, namesWidth, tableMinWidth } from '../../src/desktop/model/budget-grid';

describe('the names column\'s least width', () => {
  test('stays at CATEGORY_WIDTH while the first two chips fit in it', () => {
    expect(namesWidth(0)).toBe(CATEGORY_WIDTH);
    expect(namesWidth(CATEGORY_WIDTH - CORNER_INSET - 1)).toBe(CATEGORY_WIDTH);
  });

  test('grows to hold the first two chips whole, with the corner\'s inset, at a larger text size', () => {
    expect(namesWidth(230.4)).toBe(231 + CORNER_INSET);
    expect(namesWidth(300)).toBe(300 + CORNER_INSET);
  });

  test('is what the table and the figure columns are sized from', () => {
    const names = namesWidth(300);
    expect(tableMinWidth(2, FIGURE_MIN, names)).toBe(names + 2 * 3 * FIGURE_MIN);
    // Room for the names beyond their least width leaves the figure columns no more than the wider names took away.
    expect(figureWidth(900, 2, names)).toBeLessThanOrEqual(figureWidth(900, 2, CATEGORY_WIDTH));
  });
});

// 2026-12-04: the names column at 200px, and the search's icon sat past its edge, over the month card beside it.
describe('the corner\'s actions line', () => {
  // About what the corner measured: Add group 104px, Undo, Redo and Recent Moves 26px each, the search 26px, 2px gaps,
  // the line reaching 5px and 7px past the corner's inset.
  const ICONS = [104, 78, 26];

  test('needs its controls as icons, the gaps between, less what its margins reach past', () => {
    expect(actionsLeast(ICONS, 0, 2, -12)).toBe(104 + 78 + 26 + 4 - 12);
    expect(actionsLeast([], 0, 2, -12)).toBe(0);
  });

  test('leaves out the tools\' words, which go when the column is narrow', () => {
    expect(actionsLeast([104, 78 + 140, 26], 140, 2, -12)).toBe(actionsLeast(ICONS, 0, 2, -12));
  });

  test('widens the names column past CATEGORY_WIDTH when it needs more, so the search stays inside it', () => {
    const line = actionsLeast(ICONS, 0, 2, -12);
    expect(namesWidth(0, line)).toBe(Math.max(CATEGORY_WIDTH, line + CORNER_INSET));
    expect(namesWidth(0, 300)).toBe(300 + CORNER_INSET);
    expect(namesWidth(300, 100)).toBe(300 + CORNER_INSET);
  });
});

// 2026-12-04: at 200px, "Dining / G…  Oversp…": the name and its caption were both cut.
describe('the names column where the page has room', () => {
  test('is NAMES_ROOMY, but no more than NAMES_SHARE of the page and never under CATEGORY_WIDTH', () => {
    expect(namesRoom(1127)).toBe(NAMES_ROOMY);
    expect(namesRoom(700)).toBe(Math.floor(700 * NAMES_SHARE));
    expect(namesRoom(400)).toBe(CATEGORY_WIDTH);
    expect(namesWidth(0, 0, 1127)).toBe(NAMES_ROOMY);
    expect(namesWidth(300, 0, 1127)).toBe(300 + CORNER_INSET);
  });
});

describe('a row’s name comes before its caption', () => {
  const css = readFileSync('src/desktop/budget/budget.css', 'utf8');
  test('the name takes its own width first; the caption grows from none into what is left', () => {
    expect(css).toMatch(/\.dd-bar-caption \{[^}]*flex: 1 1 0;/);
  });
  test('the caption shows in whole pieces, wrapping away what has no room, never a cut word', () => {
    expect(css).toMatch(/\.dd-bar-caption \{[^}]*flex-wrap: wrap;[^}]*overflow: clip;/);
    expect(css).not.toMatch(/dd-bar-caption[^{]*\{[^}]*text-overflow/);
  });
});
