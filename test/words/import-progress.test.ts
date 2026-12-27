// When both views' import progress line counts items (src/engine/words/import-progress.ts).
import { expect, it } from 'vitest';
import type { ImportProgress } from '../../src/engine/import';
import { importProgressCounts } from '../../src/engine/words/import-progress';

const at = (stage: ImportProgress['stage'], current: number, total: number): ImportProgress => ({
  stage,
  current,
  total,
  overallCurrent: current,
  overallTotal: total,
});

it('counts the items of an item stage', () => {
  expect(importProgressCounts(at('transactions', 7, 1200))).toEqual({ current: '7', total: (1200).toLocaleString() });
});

it('counts nothing while checking, or in a stage with no items', () => {
  expect(importProgressCounts(at('checking', 3, 9))).toBeNull();
  expect(importProgressCounts(at('transactions', 0, 0))).toBeNull();
});
