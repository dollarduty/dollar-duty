// 2026-12-04: with several months shown, months gone by step back, their Available to Budget out of the lime box;
// months ahead draw it as this month does (2026-12-05; it was an outline). Picked in the month tense playground (src/desktop/stories).
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { monthTense, pastShown } from '../../src/desktop/model/budget-grid';

const shown = (...months: string[]) => months.map((month) => ({ month }));

describe('a shown month’s tense', () => {
  test('is past before this month, now on it, ahead after it', () => {
    expect(monthTense('2026-11', '2026-12')).toBe('past');
    expect(monthTense('2026-12', '2026-12')).toBe('now');
    expect(monthTense('2027-01', '2026-12')).toBe('ahead');
  });
  test('counts the months gone by that lead the page, and none with one month alone', () => {
    expect(pastShown(shown('2026-10', '2026-11', '2026-12'), '2026-12')).toBe(2);
    expect(pastShown(shown('2026-12', '2027-01'), '2026-12')).toBe(0);
    expect(pastShown(shown('2026-01', '2026-02'), '2026-12')).toBe(2);
    expect(pastShown(shown('2026-11'), '2026-12')).toBe(0);
  });
});

describe('the table draws it', () => {
  const table = readFileSync('src/desktop/budget/CategoryTable.tsx', 'utf8');
  const css = readFileSync('src/desktop/budget/budget.css', 'utf8');
  test('past figures in the secondary ink, pills unfilled, overspent red, full ink while edited', () => {
    expect(table).toMatch(/td\.num:nth-child\(-n \+ \$\{1 \+ MONEY \* past\}\):not\(:focus-within\) \*/);
    expect(table).toMatch(/\.dd-avail \{\s*background-color: transparent;/);
    expect(table).toMatch(/\.dd-avail\.neg \*\) \{\s*color: var\(--d-neg-text\);/);
    expect(table).toMatch(/data-tense=\{months\.length > 1 \? monthTense\(m\.month, thisMonth\) : undefined\}/);
  });
  test('Available to Budget: quiet gone by, red kept', () => {
    expect(css).toMatch(/\.dd-month-head\[data-tense='past'\] \.dd-atb-figure\.pos \{\s*background-color: transparent;/);
    expect(css).toMatch(/\.dd-month-head\[data-tense='past'\] \.dd-atb-figure:not\(\.neg\)/);
  });
  // 2026-12-05: months ahead draw it as this month does, the lime box and its hover, no outline of their own.
  test('Available to Budget: months ahead as this month', () => {
    expect(css).not.toMatch(/data-tense='ahead'/);
    expect(css).toMatch(/\.dd-month-head:not\(\[data-tense='past'\]\) button\.dd-atb-figure\.pos:hover/);
  });
});
