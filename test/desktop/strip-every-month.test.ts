// 2026-12-04: the month strip lists every month of the year, January to December, as YNAB 4's did, at every width,
// not a run of months around the shown ones that grew and shrank with the title bar's room. Where twelve short names
// don't fit it draws one letter each (the full name in its label and tooltip), and below that it is never cut or
// scrolled inside: it asks the title bar for its least, and a narrower window or a zoom scrolls the page as a whole.
// Today is this month's accent ink (2026-12-05; it was a dot, now the selected month's); the Today button is gone.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { addMonths } from '../../src/engine/budget';
import { shownMonths, stripAnchor, stripForm, stripMinWidth, stripMonths, stripTight } from '../../src/desktop/model/budget-grid';

// About what the title bar measures: the year and two arrows 132px; a short name with its padding 44px, a letter 21px.
const FIXED = 132;
const SHORT = 44;
const NARROW = 21;
const year = (y: number) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);

describe('the months the strip lists', () => {
  // 2026-12-05: one year, January to December, never sliding across a new year (YNAB 4's strip).
  test('the month’s year, January to December, whatever the month', () => {
    expect(stripMonths('2026-03')).toEqual(year(2026));
    expect(stripMonths('2026-12')).toEqual(year(2026));
    expect(stripMonths('2027-01')).toEqual(year(2027));
  });
  test('its year is the selected month’s, where that is shown', () => {
    expect(stripAnchor('2026-12', 3, '2026-12')).toBe('2026-12');
    expect(stripAnchor('2026-12', 3, '2027-02')).toBe('2027-02');
    expect(stripAnchor('2026-11', 3, '2027-01')).toBe('2027-01');
  });
  test('else the first shown month’s', () => {
    expect(stripAnchor('2026-12', 3, undefined)).toBe('2026-12');
    expect(stripAnchor('2026-12', 3, '2027-03')).toBe('2026-12');
    expect(stripAnchor('2026-12', 1, '2027-01')).toBe('2026-12');
  });
  test('December to February, December selected, lists only 2026: January and February are not on it', () => {
    const run = stripMonths(stripAnchor('2026-12', 3, '2026-12'));
    expect(run).toEqual(year(2026));
    expect(run).not.toContain('2027-01');
  });
  test('the selected month is always on it, whatever the first and however many', () => {
    for (let i = 0; i < 24; i++)
      for (const count of [1, 2, 3])
        for (let k = 0; k < count; k++) {
          const first = addMonths('2026-01', i);
          const selected = addMonths(first, k);
          expect(stripMonths(stripAnchor(first, count, selected)), `${first} ×${count}`).toContain(selected);
        }
  });
});

describe('the strip’s three marks, one meaning each', () => {
  const file = readFileSync(`${process.cwd()}/src/desktop/budget/MonthPicker.tsx`, 'utf8');
  const picker = file.slice(file.indexOf('export function MonthStrip'), file.indexOf('function room('));
  const css = readFileSync(`${process.cwd()}/src/desktop/budget/budget.css`, 'utf8');
  // 2026-12-05: a margin and a fixed width's slack sat between the year and January; only its padding does now.
  test('the year sits against its months: no margin, no fixed width', () => {
    const rules = [...css.matchAll(/\.dd-strip \.dd-strip-year \{([^}]*)\}/g)].map((r) => r[1]).join('');
    expect(rules).not.toMatch(/margin|inline-size|(?<!-)width/);
  });
  test('today is aria-current, and the accent ink', () => {
    expect(picker).toMatch(/aria-current=\{m === current \? 'date' : undefined\}/);
    expect(css).toMatch(/\.dd-strip-month\[aria-current='date'\] \{[^}]*color: var\(--d-accent\)/);
  });
  test('the shown months are the chosen fill, in the text’s ink, and say so to a screen reader', () => {
    expect(css).toMatch(/\.dd-strip-month\[data-shown\] \{[^}]*background-color: var\(--d-selected\);[^}]*color: var\(--d-text\)/);
    expect(picker).toContain("kind === 'shown' && 'shown'");
  });
  test('the dot is the selected month, only where more than one shows', () => {
    expect(picker).toMatch(/const dotted = count > 1 && selected && shown\.has\(selected\)/);
    expect(css).toMatch(/\.dd-strip-month\[data-selected\]::after/);
    expect(css).not.toMatch(/\.dd-strip-month\[data-today\]/);
  });
});

describe('the names the strip draws', () => {
  test('short names where all twelve fit beside the year and the arrows', () => {
    expect(stripForm(FIXED + 12 * SHORT, FIXED, SHORT)).toBe('short');
    expect(stripForm(5000, FIXED, SHORT)).toBe('short');
  });
  test('one letter each where they don’t: never fewer months', () => {
    expect(stripForm(FIXED + 12 * SHORT - 1, FIXED, SHORT)).toBe('narrow');
  });
  test('nothing measured yet (the first frame) draws short names', () => {
    expect(stripForm(0, 0, 0)).toBe('short');
  });
});

// 2026-12-27: the folded sidebar's rail took 56px of a half-width window, and the budget scrolled sideways.
describe('the tight strip', () => {
  test('is drawn only where the letters don’t fit', () => {
    expect(stripTight(400, 400)).toBe(false);
    expect(stripTight(399, 400)).toBe(true);
  });
  test('nothing measured yet is not tight', () => {
    expect(stripTight(0, 0)).toBe(false);
  });
});

describe('the strip’s least width', () => {
  test('the year, the arrows and twelve months in letters: narrower than this the page scrolls, not the strip', () => {
    expect(stripMinWidth(FIXED, NARROW)).toBe(FIXED + 12 * NARROW);
  });
});

describe('the strip on the page', () => {
  const file = readFileSync(`${process.cwd()}/src/desktop/budget/MonthPicker.tsx`, 'utf8');
  const picker = file.slice(file.indexOf('export function MonthStrip'), file.indexOf('function room('));
  test('lists no month of another year', () => {
    expect(picker).not.toContain('data-turn');
  });
  test('names each month in full for a letter’s tooltip, and in its label', () => {
    expect(picker).toMatch(/title=\{monthName\(m, dates\)\}/);
    expect(picker).toMatch(/aria-label=\{\[`\$\{shortMonthName\(m, dates\)\} \$\{year\}`/);
  });
});

describe('the months shown', () => {
  test('are the months chosen, however narrow the window', () => {
    expect(shownMonths(3)).toBe(3);
    expect(shownMonths(2)).toBe(2);
    expect(shownMonths(1)).toBe(1);
  });
});
