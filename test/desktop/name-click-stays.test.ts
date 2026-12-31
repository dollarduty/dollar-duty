// A click beside a name opens a Budgeted figure in a month in view, never one scrolled out of sight (2026-12-04: with three
// months shown and October scrolled to, a click opened December's figure, this month's, and carried the page there).
import { describe, expect, test } from 'vitest';
import { openedMonth } from '../../src/desktop/model/budget-grid';

// Three months' figures, 400px apart; the names cover up to 260px, the page ends at 944px.
const at = (offset: number) => [
  { month: '2026-10', start: 400 - offset, end: 520 - offset },
  { month: '2026-11', start: 800 - offset, end: 920 - offset },
  { month: '2026-12', start: 1200 - offset, end: 1320 - offset },
];
const view = { start: 260, end: 944 };

describe('the month a click beside a name opens', () => {
  test('the inspected month while its figure is in view', () => {
    expect(openedMonth(at(400), view, '2026-12')).toBe('2026-12');
  });
  test('the first month in view when the inspected one is scrolled away', () => {
    expect(openedMonth(at(0), view, '2026-12')).toBe('2026-10');
  });
  test('a figure half under the names is not in view', () => {
    expect(openedMonth(at(200), view, '2026-12')).toBe('2026-11');
  });
  test('the inspected month when no figure is wholly in view', () => {
    expect(openedMonth(at(0), { start: 260, end: 300 }, '2026-12')).toBe('2026-12');
  });
});
