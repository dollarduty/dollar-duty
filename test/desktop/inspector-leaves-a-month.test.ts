// Widening the inspector cut the budget's months off the page's edge (Available out of sight, the page scrolling
// sideways) wherever half the room was less than one whole month. Its most now leaves the page that much.
import { describe, expect, test } from 'vitest';
import { CATEGORY_WIDTH, FIGURE_MIN, PAGE_PADDING, tableMinWidth } from '../../src/desktop/model/budget-grid';
import { clampPanel, dragPanel, keyPanel, panelMost, SIDE_PANEL_MIN } from '../../src/desktop/model/side-panel-width';

const page = tableMinWidth(1, FIGURE_MIN, CATEGORY_WIDTH) + PAGE_PADDING;
// A window that leaves 357px beside one month: less than half of it.
const total = page + 357; // one month's least

describe('the inspector never leaves the page less than one month', () => {
  test('a partial window: its most is what one month leaves, not half', () => {
    expect(panelMost(total, page)).toBe(total - page);
    expect(total - panelMost(total, page)).toBeGreaterThanOrEqual(page);
  });
  test('a full window: half the room, up to its most', () => {
    expect(panelMost(1400, page)).toBe(360);
    expect(panelMost(600)).toBe(300);
  });
  test('too narrow for both: it keeps its least and the page scrolls', () => {
    expect(panelMost(page + 100, page)).toBe(SIDE_PANEL_MIN);
  });
  test('dragging and the keys stop there too', () => {
    expect(clampPanel(600, total, page)).toBe(total - page);
    expect(dragPanel(300, 600, 0, false, total, page)).toBe(total - page);
    expect(dragPanel(300, 0, 600, true, total, page)).toBe(total - page);
    expect(keyPanel(280, 'End', false, total, page)).toBe(total - page);
    // A step from just under its most (less than one step, 16px, away) stops at it.
    expect(keyPanel(total - page - 8, 'ArrowLeft', false, total, page)).toBe(total - page);
  });
});
