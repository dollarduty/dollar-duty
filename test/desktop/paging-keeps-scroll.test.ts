// Paging the months never scrolls the budget table up or down. The month asked for is brought into view sideways only
// (revealSideways): scrollIntoView's block 'nearest' on a head in the pinned header, under the page's
// scroll-padding-block-start, scrolled up by the header's height on every page (2026-12-05: 600 → 517 → 411 → 305px).
import { describe, expect, test } from 'vitest';
import { nearestDelta } from '../../src/desktop/ui/reveal-sideways';


describe('the least sideways scroll', () => {
  test('is none for a month already in view', () => {
    expect(nearestDelta(300, 500, 200, 900)).toBe(0);
  });
  test('brings a month past the end back to the end', () => {
    expect(nearestDelta(1000, 1200, 200, 900)).toBe(300);
  });
  test('brings a month before the start (under the pinned names) to the start', () => {
    expect(nearestDelta(100, 300, 200, 900)).toBe(-100);
  });
  test('is none for a month wider than the view and covering it', () => {
    expect(nearestDelta(100, 1000, 200, 900)).toBe(0);
  });
});
