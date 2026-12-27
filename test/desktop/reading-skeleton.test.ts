// The placeholder over a budget being read: it stays a moment once shown, and it is drawn as the budget page is (rows
// to fill a tall window, the layout the reader last chose), with only the budget's own words and figures as bars.
import { describe, expect, it } from 'vitest';
import {
  holdFor,
  LEAST_SHOWN_MS,
  parseBudgetSizes,
  parseSidebarShape,
  rememberedBudgetedWord,
  SHOW_AFTER_MS,
  skeletonRows,
} from '../../src/desktop/model/reading-skeleton';

describe('how long the placeholder stays', () => {
  it('is not held when the read ended before it showed', () => {
    expect(holdFor(0)).toBe(0);
    expect(holdFor(SHOW_AFTER_MS - 1)).toBe(0);
  });
  it('is held to its least time once shown, then let go', () => {
    expect(holdFor(SHOW_AFTER_MS)).toBe(LEAST_SHOWN_MS);
    expect(holdFor(SHOW_AFTER_MS + 100)).toBe(LEAST_SHOWN_MS - 100);
    expect(holdFor(SHOW_AFTER_MS + LEAST_SHOWN_MS)).toBe(0);
    expect(holdFor(60_000)).toBe(0);
  });
});

describe('the rows it draws', () => {
  it('start with a group, mix groups and categories, and are the same every time', () => {
    const rows = skeletonRows(30, 2);
    expect(rows).toHaveLength(30);
    expect(rows[0]?.group).toBe(true);
    expect(rows.filter((r) => r.group).length).toBeGreaterThan(3);
    expect(rows.filter((r) => !r.group).length).toBeGreaterThan(15);
    expect(skeletonRows(30, 2)).toEqual(rows);
  });
  it('give each month its Assigned and Activity bar, of unequal widths', () => {
    const rows = skeletonRows(30, 3);
    expect(rows.every((r) => r.figures.length === 3)).toBe(true);
    const widths = new Set(rows.flatMap((r) => r.figures.flat()));
    expect(widths.size).toBeGreaterThan(3);
    expect(Math.max(...widths)).toBeLessThanOrEqual(70);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(30);
  });
});

describe('the word the first column wears', () => {
  it('is remembered only if it is a word the page uses', () => {
    expect(rememberedBudgetedWord('Assigned')).toBe('Assigned');
    expect(rememberedBudgetedWord('Budgeted')).toBe('Budgeted');
    expect(rememberedBudgetedWord('<img src=x>')).toBeNull();
    expect(rememberedBudgetedWord(null)).toBeNull();
  });
});

describe('the sidebar placeholder', () => {
  it('draws only known group titles and small counts from what was stored', () => {
    const ok = JSON.stringify([
      { title: 'Cash', rows: 3 },
      { title: 'Closed', rows: 0 },
    ]);
    expect(parseSidebarShape(ok)).toEqual([
      { title: 'Cash', rows: 3 },
      { title: 'Closed', rows: 0 },
    ]);
    expect(parseSidebarShape(JSON.stringify([{ title: '<b>x</b>', rows: 2 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: -1 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: 1.5 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: 400 }]))?.[0]?.rows).toBe(12);
    expect(parseSidebarShape('not json')).toBeNull();
    expect(parseSidebarShape(null)).toBeNull();
  });
});

describe('the sizes the page measured last', () => {
  it('are read back as stored', () => {
    expect(parseBudgetSizes('{"chips":248,"actions":208.2,"dates":"en-US-u-nu-latn","more":true}')).toEqual({
      chips: 248,
      actions: 208.2,
      dates: 'en-US-u-nu-latn',
      more: true,
    });
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":"de"}')).toEqual({
      chips: 200,
      actions: 0,
      dates: 'de',
      more: false,
    });
  });
  it('are nothing when missing, damaged or out of range', () => {
    expect(parseBudgetSizes(null)).toBeNull();
    expect(parseBudgetSizes('not json')).toBeNull();
    expect(parseBudgetSizes('null')).toBeNull();
    expect(parseBudgetSizes('{"chips":-1,"actions":0,"least":90,"dates":"en"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":200,"actions":1e9,"dates":"en"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":"200","actions":0,"least":90,"dates":"en"}')).toBeNull();
  });
  it('never carry a stored locale that is not one, since it names the months', () => {
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":"<img src=x>"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":""}')).toBeNull();
  });
});
