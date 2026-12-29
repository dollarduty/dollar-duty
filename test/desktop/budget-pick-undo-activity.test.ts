// The budget page's checkboxes (model/selection.ts), its Undo and Redo buttons' words (model/undo.ts), and the order the
// Activity popover lists a category's transactions in (model/activity.ts).
import { describe, expect, test } from 'vitest';
import type { Month, Transaction } from '../../src/engine/budget/model';
import { groupBoxPicks, groupState, withAll } from '../../src/desktop/model/selection';
import { pickedTotals } from '../../src/engine/budget/totals';
import { undoButtonText } from '../../src/desktop/model/undo';
import { newestFirst } from '../../src/desktop/model/activity';

describe('picking categories', () => {
  test('a checkbox adds a category, or takes it away, keeping the order picked', () => {
    expect(withAll(['a'], ['b'], true)).toEqual(['a', 'b']);
    expect(withAll(['a', 'b'], ['a'], false)).toEqual(['b']);
  });
  test('a group’s checkbox picks all its categories, adding none twice, or takes them all away', () => {
    expect(withAll(['x', 'b'], ['a', 'b', 'c'], true)).toEqual(['x', 'b', 'a', 'c']);
    expect(withAll(['x', 'b', 'a'], ['a', 'b', 'c'], false)).toEqual(['x']);
  });
  test('a group’s checkbox is ticked when all are picked, mixed when some are', () => {
    expect(groupState(['a', 'b'], ['a', 'b'])).toBe('all');
    expect(groupState(['a'], ['a', 'b'])).toBe('some');
    expect(groupState(['x'], ['a', 'b'])).toBe('none');
    expect(groupState(['x'], [])).toBe('none');
  });
  test('a group’s checkbox picks all only when none are picked; mixed or ticked, it takes them away', () => {
    expect(groupBoxPicks('none')).toBe(true);
    expect(groupBoxPicks('some')).toBe(false);
    expect(groupBoxPicks('all')).toBe(false);
    const picked = ['b', 'c'];
    expect(withAll(picked, ['a', 'b', 'c'], groupBoxPicks(groupState(picked, ['a', 'b', 'c'])))).toEqual([]);
  });
});

describe('what the picked categories add up to', () => {
  const month = {
    month: '2026-11',
    categories: { pet: [40, -40, 0], kids: [0, 0, 0.1], care: [800.2, -800, 0.3] },
  } as unknown as Month;
  test('each figure added as a group’s is, to the currency’s cents, and what was left over from last month', () => {
    expect(pickedTotals(month, ['pet', 'kids', 'care'], { digits: 2 })).toEqual({
      budgeted: 840.2,
      activity: -840,
      available: 0.4,
      start: 0.2,
    });
  });
  test('a category the month has no figures for adds nothing', () => {
    expect(pickedTotals(month, ['pet', 'gone'], { digits: 2 })).toEqual({
      budgeted: 40,
      activity: -40,
      available: 0,
      start: 0,
    });
  });
});

describe('Undo and Redo on the budget', () => {
  test('each names what it takes back, and its key', () => {
    expect(undoButtonText('Undo', 'Pet Care: $40.00 to $55.00', '⌘Z')).toBe('Undo Pet Care: $40.00 to $55.00 (⌘Z)');
    expect(undoButtonText('Redo', 'Pet Care: $40.00 to $55.00', '⇧⌘Z')).toBe('Redo Pet Care: $40.00 to $55.00 (⇧⌘Z)');
  });
  test('or that there is nothing to take back', () => {
    expect(undoButtonText('Undo', null, '⌘Z')).toBe('Nothing to undo');
    expect(undoButtonText('Redo', null, '⇧⌘Z')).toBe('Nothing to redo');
  });
});

describe('a category’s activity, opened in place', () => {
  const t = (id: string, date: string) => ({ id, date }) as Transaction;
  test('newest first; on one day, in the register’s order', () => {
    expect(
      newestFirst([t('a', '2026-11-02'), t('b', '2026-11-13'), t('c', '2026-11-13'), t('d', '2026-11-01')]).map(
        (x) => x.id,
      ),
    ).toEqual(['b', 'c', 'a', 'd']);
  });
});
