// Dragging in the budget's category column: the move each drop sends, as Actual places a dropped row.
import { describe, expect, test } from 'vitest';
import type { CategoryGroup } from '../../src/engine/budget/model';
import { dropChange } from '../../src/desktop/model/reorder';

const group = (id: string, cats: string[]): CategoryGroup => ({
  id,
  name: id,
  debt: false,
  categories: cats.map((c) => ({ id: c, name: c, group: id, income: false })),
});
const groups = [group('G1', ['a', 'b', 'c']), group('G2', ['d', 'e']), group('G3', [])];

describe('a category dropped', () => {
  test('on the upper half of a row goes before it; on the lower half, after it', () => {
    expect(dropChange(groups, { category: 'a' }, { category: 'c' }, false)).toEqual({
      moveCategory: 'a',
      masterId: 'G1',
      before: 'c',
    });
    expect(dropChange(groups, { category: 'a' }, { category: 'c' }, true)).toEqual({
      moveCategory: 'a',
      masterId: 'G1',
      before: null,
    });
    expect(dropChange(groups, { category: 'c' }, { category: 'a' }, true)).toEqual({
      moveCategory: 'c',
      masterId: 'G1',
      before: 'b',
    });
  });

  test('into another master category, or on its row to its top', () => {
    expect(dropChange(groups, { category: 'b' }, { category: 'd' }, true)).toEqual({
      moveCategory: 'b',
      masterId: 'G2',
      before: 'e',
    });
    expect(dropChange(groups, { category: 'b' }, { group: 'G2' }, false)).toEqual({
      moveCategory: 'b',
      masterId: 'G2',
      before: 'd',
    });
    expect(dropChange(groups, { category: 'b' }, { group: 'G3' }, true)).toEqual({
      moveCategory: 'b',
      masterId: 'G3',
      before: null,
    });
  });

  test('on itself, nothing', () => {
    expect(dropChange(groups, { category: 'b' }, { category: 'b' }, true)).toBeNull();
  });
});

describe('a master category dropped', () => {
  test('before or after another', () => {
    expect(dropChange(groups, { group: 'G3' }, { group: 'G1' }, false)).toEqual({ moveGroup: 'G3', before: 'G1' });
    expect(dropChange(groups, { group: 'G1' }, { group: 'G2' }, true)).toEqual({ moveGroup: 'G1', before: 'G3' });
    expect(dropChange(groups, { group: 'G1' }, { group: 'G3' }, true)).toEqual({ moveGroup: 'G1', before: null });
  });

  test("on a category, in that category's master category's place; on itself, nothing", () => {
    expect(dropChange(groups, { group: 'G3' }, { category: 'e' }, true)).toEqual({ moveGroup: 'G3', before: 'G2' });
    expect(dropChange(groups, { group: 'G1' }, { category: 'a' }, false)).toBeNull();
  });
});

describe('an account dropped in the sidebar', () => {
  const accounts = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  test('before the one under it, or after it', async () => {
    const { accountDrop } = await import('../../src/desktop/model/reorder');
    expect(accountDrop(accounts, 'C', 'A', false)).toEqual({ moveAccount: 'C', before: 'A' });
    expect(accountDrop(accounts, 'A', 'B', true)).toEqual({ moveAccount: 'A', before: 'C' });
    expect(accountDrop(accounts, 'A', 'C', true)).toEqual({ moveAccount: 'A', before: null });
    expect(accountDrop(accounts, 'B', 'B', true)).toBeNull();
  });
});
