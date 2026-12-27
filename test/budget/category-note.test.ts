// A category's and a master category's own note (as YNAB 4 has), apart from each month's: read into the
// view, written to the entity as desktop's note icon does, and removed (null) when saved empty.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';
import { readBudget } from '../../src/engine/budget/view/view';
import { ORIGIN_MONTH } from '../support/origin';

const HIDDEN = 'MasterCategory/__Hidden__';
const synced = new Map<string, Entity>(
  [
    { entityType: 'masterCategory', entityId: HIDDEN, name: 'Hidden Categories', sortableIndex: -1073741824 },
    {
      entityType: 'masterCategory',
      entityId: 'BILLS',
      name: 'Bills',
      note: 'Paid from checking',
      sortableIndex: 1879048191,
    },
    {
      entityType: 'category',
      entityId: 'RENT',
      name: 'Rent',
      masterCategoryId: 'BILLS',
      sortableIndex: 0,
      note: 'Due on the 1st\nLandlord: made-up name',
    },
    {
      entityType: 'category',
      entityId: 'PHONE',
      name: 'Phone',
      masterCategoryId: 'BILLS',
      sortableIndex: 1073741823,
      note: null,
    },
    {
      entityType: 'category',
      entityId: 'OLD',
      name: 'Bills ` Gym ` BILLS',
      masterCategoryId: HIDDEN,
      sortableIndex: 0,
      note: 'Cancelled',
    },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

describe('a category’s own note', () => {
  it('is read into the view for categories, hidden ones and groups', () => {
    const b = readBudget(synced, undefined, {}, ORIGIN_MONTH);
    const bills = b.groups.find((g) => g.id === 'BILLS');
    expect(bills?.note).toBe('Paid from checking');
    expect(bills?.categories.find((c) => c.id === 'RENT')?.note).toBe('Due on the 1st\nLandlord: made-up name');
    expect(bills?.categories.find((c) => c.id === 'PHONE')).not.toHaveProperty('note');
    expect(b.hiddenCategories.find((c) => c.id === 'OLD')?.note).toBe('Cancelled');
  });

  it('is written to the category and to the master category, trimmed, and undone', () => {
    const out = record(emptyLog(), { categoryNote: 'PHONE', note: '  Family plan  ' }, synced, ids());
    expect(out.done).toBe('note-saved');
    expect(fold(synced, out.log).entities.get('PHONE')).toMatchObject({ note: 'Family plan' });
    const undone = toggle(out.log, out.entry, synced, ids());
    expect(undone?.undone).toBe(true);
    expect(fold(synced, undone!.log).entities.get('PHONE')?.note ?? null).toBeNull();

    const group = record(emptyLog(), { categoryNote: 'BILLS', note: 'From savings' }, synced, ids());
    expect(fold(synced, group.log).entities.get('BILLS')).toMatchObject({ note: 'From savings' });
  });

  it('saved empty is removed, null as desktop’s Delete leaves it', () => {
    const out = record(emptyLog(), { categoryNote: 'RENT', note: '  ' }, synced, ids());
    expect(out.done).toBe('note-removed');
    expect(fold(synced, out.log).entities.get('RENT')?.note).toBeNull();
  });

  it('changes nothing when unchanged, or on Hidden Categories itself', () => {
    expect(record(emptyLog(), { categoryNote: 'BILLS', note: 'Paid from checking ' }, synced, ids()).done).toBeNull();
    expect(record(emptyLog(), { categoryNote: HIDDEN, note: 'x' }, synced, ids()).done).toBeNull();
    expect(record(emptyLog(), { categoryNote: 'NOPE', note: 'x' }, synced, ids()).done).toBeNull();
  });
});
