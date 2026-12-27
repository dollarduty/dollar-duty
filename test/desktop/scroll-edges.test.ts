// The budget's edge cues: a shade by the pinned names while months lie under them, one at the far edge while more lie past
// it (2026-12-04: YNAB's table gives no sign of either, and its names scroll away with the months).
import { describe, expect, test } from 'vitest';
import { scrollEdges } from '../../src/desktop/budget/scroll-edges';

describe('the edge cues', () => {
  test('show neither where the months fit', () => {
    expect(scrollEdges(0, 700, 700)).toEqual({ start: false, end: false });
  });

  test('show only the far one at the start', () => {
    expect(scrollEdges(0, 798, 499)).toEqual({ start: false, end: true });
  });

  test('show both part way along', () => {
    expect(scrollEdges(120, 798, 499)).toEqual({ start: true, end: true });
  });

  test('show only the names one at the end, a zoomed page\'s fraction short of it too', () => {
    expect(scrollEdges(299, 798, 499)).toEqual({ start: true, end: false });
    expect(scrollEdges(298.5, 798, 499)).toEqual({ start: true, end: false });
  });

  test('read a right-to-left page\'s negative scroll the same', () => {
    expect(scrollEdges(-120, 798, 499)).toEqual({ start: true, end: true });
    expect(scrollEdges(-299, 798, 499)).toEqual({ start: true, end: false });
  });
});
