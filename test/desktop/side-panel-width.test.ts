import { describe, expect, test } from 'vitest';
import {
  dragPanel,
  SIDE_PANEL_MIN,
  panelMost,
  keyPanel,
  storedPanelWidth,
} from '../../src/desktop/model/side-panel-width';

// The side panel (History, the budget's inspector) sits at the reading end, so its edge widens it moving toward the start, and it never takes more than
// half the room it shares with the page (as new YNAB's), nor less than its least.
describe('the side panel edge', () => {
  const ROOM = 1000;
  test('dragged toward the start it widens; toward the end it narrows', () => {
    expect(dragPanel(320, 700, 680, false, ROOM)).toBe(340);
    expect(dragPanel(320, 700, 710, false, ROOM)).toBe(310);
    expect(dragPanel(320, 300, 320, true, ROOM)).toBe(340);
  });
  test('kept between its least and half the room', () => {
    expect(dragPanel(320, 700, 100, false, ROOM)).toBe(360); // SIDE_PANEL_MAX, under half
    expect(dragPanel(320, 700, 900, false, ROOM)).toBe(SIDE_PANEL_MIN);
    expect(panelMost(400)).toBe(SIDE_PANEL_MIN);
  });
  test('the keys move it a step, to either end, or back to the default', () => {
    expect(keyPanel(320, 'ArrowLeft', false, ROOM)).toBe(336);
    expect(keyPanel(320, 'ArrowLeft', true, ROOM)).toBe(304);
    expect(keyPanel(320, 'Home', false, ROOM)).toBe(SIDE_PANEL_MIN);
    expect(keyPanel(320, 'End', false, ROOM)).toBe(360); // SIDE_PANEL_MAX, under half
    expect(keyPanel(320, 'Enter', false, ROOM)).toBe('reset');
    expect(keyPanel(320, 'a', false, ROOM)).toBeNull();
  });
  test('a kept width that is not a width is the default', () => {
    expect(storedPanelWidth(null)).toBeNull();
    expect(storedPanelWidth('wide')).toBeNull();
    expect(storedPanelWidth('100')).toBe(SIDE_PANEL_MIN);
    expect(storedPanelWidth('400')).toBe(400);
  });
  test('a width kept from before the least was raised is drawn at the least, its labels whole', () => {
    expect(SIDE_PANEL_MIN).toBe(300);
    expect(storedPanelWidth('260')).toBe(300);
  });
});
