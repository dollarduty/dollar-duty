// The inspector could be dragged to half the window, 700px and more on a wide one, its labels and amounts drifting far
// apart. It stops at what its widest line needs: the longest label it always shows beside −$1,000,000,000.00.
import { describe, expect, test } from 'vitest';
import { clampPanel, dragPanel, keyPanel, panelMost, SIDE_PANEL_MAX, SIDE_PANEL_MAX_REM } from '../../src/desktop/model/side-panel-width';

describe('the inspector has a most width', () => {
  test('wide enough for its widest line, no more', () => {
    // "Reset Assigned Amounts" 151px + 8px + −$1,000,000,000.00 129px + padding 70px, measured at its 13px text.
    expect(SIDE_PANEL_MAX).toBeGreaterThanOrEqual(151 + 8 + 129 + 70);
    expect(SIDE_PANEL_MAX).toBe(360);
    expect(SIDE_PANEL_MAX_REM).toBe(22.5);
  });
  test('a wide window stops it at the most, not half', () => {
    expect(panelMost(1400)).toBe(SIDE_PANEL_MAX);
    expect(panelMost(2400, 612)).toBe(SIDE_PANEL_MAX);
  });
  test('dragging, the keys and a kept width stop there', () => {
    expect(dragPanel(300, 1000, 0, false, 2000)).toBe(SIDE_PANEL_MAX);
    expect(keyPanel(300, 'End', false, 2000)).toBe(SIDE_PANEL_MAX);
    expect(clampPanel(900, 2000)).toBe(SIDE_PANEL_MAX);
  });
  test('a larger text size moves the most with it', () => {
    expect(panelMost(2000, 0, SIDE_PANEL_MAX_REM * 20)).toBe(450);
    expect(dragPanel(300, 1000, 0, false, 2000, 0, SIDE_PANEL_MAX_REM * 20)).toBe(450);
  });
  test('a narrower window keeps the tighter limits', () => {
    expect(panelMost(600)).toBe(300);
    expect(panelMost(940, 612)).toBe(328);
  });
});
