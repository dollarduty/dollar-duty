// The one month step the budget and the screens share: it crosses years both ways and never reads a Date.
import { expect, it } from 'vitest';
import { addMonths } from '../../src/engine/budget/model';

it('steps a month, across the turn of a year in either direction', () => {
  expect(addMonths('2026-10', 1)).toBe('2026-11');
  expect(addMonths('2026-12', 1)).toBe('2027-01');
  expect(addMonths('2026-01', -1)).toBe('2025-12');
  expect(addMonths('2026-10', -10)).toBe('2025-12');
  expect(addMonths('2026-10', 0)).toBe('2026-10');
});
