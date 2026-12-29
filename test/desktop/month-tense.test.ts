// 2026-12-04: months gone by step back, their Available to Budget out of the lime box (shown alone too, since
// 2026-12-29; their rows only beside other months); months ahead draw it as this month does (2026-12-05; it was an
// outline). Picked in the month tense playground (src/desktop/stories).
import { describe, expect, test } from 'vitest';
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
