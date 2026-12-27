// Managing categories (src/engine/budget/changes/categories.ts) as desktop's budget screen does: hiding renames a category
// for where it was and moves it under Hidden, showing it puts it back, and deleting takes its month rows with it.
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
    { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', sortableIndex: 1879048191 },
    { entityType: 'masterCategory', entityId: 'FUN', name: 'Fun', sortableIndex: 2013265919 },
    { entityType: 'category', entityId: 'RENT', name: 'Rent', masterCategoryId: 'BILLS', sortableIndex: 0 },
    { entityType: 'category', entityId: 'PHONE', name: 'Phone', masterCategoryId: 'BILLS', sortableIndex: 1073741823 },
    { entityType: 'category', entityId: 'GAMES', name: 'Games', masterCategoryId: 'FUN', sortableIndex: 0 },
    { entityType: 'monthlyBudget', entityId: 'MB/2026-01', month: '2026-01-01' },
    { entityType: 'monthlyCategoryBudget', entityId: 'MCB/2026-01/PHONE', categoryId: 'PHONE', budgeted: 20 },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}
const stateOf = (out: ReturnType<typeof record>) => fold(synced, out.log).entities;

describe('categories', () => {
  it('keeps desktop’s own Income and internal master categories out of sight and out of reach when the budget holds them as entities', () => {
    // Some budgets carry them in the file, at desktop's built-in indexes; desktop takes them for its own.
    const held = new Map(synced);
    for (const e of [
      {
        entityType: 'masterCategory',
        entityId: 'MasterCategory/__Income__',
        name: 'Income',
        type: 'INFLOW',
        deleteable: false,
        sortableIndex: 1073741823,
      },
      {
        entityType: 'masterCategory',
        entityId: 'MasterCategory/__Internal__',
        name: '__Internal__',
        type: 'OUTFLOW',
        deleteable: false,
        sortableIndex: 1610612735,
      },
    ] as Entity[])
      held.set(e.entityId, e);
    const b = readBudget(held, undefined, {}, ORIGIN_MONTH);
    expect(b.groups.map((g) => g.name)).toEqual(['Bills', 'Fun']);
    // A new group still goes between the internal one and Bills.
    const group = record(emptyLog(), { addGroup: { name: 'Savings' } }, held, ids());
    expect(fold(held, group.log).entities.get('ID1')).toMatchObject({
      entityType: 'masterCategory',
      sortableIndex: 1744830463,
    });
    for (const id of ['MasterCategory/__Income__', 'MasterCategory/__Internal__']) {
      expect(record(emptyLog(), { editGroup: id, set: { name: 'Mine' } }, held, ids()).done).toBeNull();
      expect(record(emptyLog(), { deleteGroup: id }, held, ids()).done).toBeNull();
      expect(record(emptyLog(), { addCategory: { name: 'Water', masterId: id } }, held, ids()).done).toBeNull();
      expect(record(emptyLog(), { moveCategory: 'RENT', masterId: id, before: null }, held, ids()).done).toBeNull();
      expect(record(emptyLog(), { moveGroup: id, before: 'BILLS' }, held, ids()).done).toBeNull();
    }
  });

  it('adds a category at the end of its master category, and a master category before the budget’s first', () => {
    const cat = record(emptyLog(), { addCategory: { name: ' Water ', masterId: 'BILLS' } }, synced, ids());
    expect(cat.done).toBe('category-added');
    expect(stateOf(cat).get('ID1')).toMatchObject({
      entityType: 'category',
      name: 'Water',
      masterCategoryId: 'BILLS',
      sortableIndex: 1610612735,
    });
    const group = record(emptyLog(), { addGroup: { name: 'Savings' } }, synced, ids());
    // Between desktop's built-in internal master category (1610612735) and Bills.
    expect(stateOf(group).get('ID1')).toMatchObject({
      entityType: 'masterCategory',
      name: 'Savings',
      sortableIndex: 1744830463,
    });
  });

  it('refuses names desktop refuses', () => {
    expect(record(emptyLog(), { addCategory: { name: 'rent', masterId: 'BILLS' } }, synced, ids()).done).toBe(
      'category-name-taken',
    );
    expect(record(emptyLog(), { addCategory: { name: 'a:b', masterId: 'BILLS' } }, synced, ids()).done).toBe(
      'category-name-invalid',
    );
    expect(record(emptyLog(), { addGroup: { name: 'Income' } }, synced, ids()).done).toBe('category-name-invalid');
    expect(record(emptyLog(), { editGroup: 'BILLS', set: { name: 'fun' } }, synced, ids()).done).toBe(
      'category-name-taken',
    );
    // The same name in another master category is fine, as on desktop.
    expect(record(emptyLog(), { editCategory: 'GAMES', set: { name: 'Phone' } }, synced, ids()).done).toBe(
      'category-saved',
    );
  });

  it('hides a category under its mangled name, shows it again where it was, and undoes the hiding', () => {
    const hid = record(emptyLog(), { editCategory: 'PHONE', set: { hidden: true } }, synced, ids());
    expect(hid.done).toBe('category-hidden');
    expect(stateOf(hid).get('PHONE')).toMatchObject({
      masterCategoryId: HIDDEN,
      name: 'Bills ` Phone ` BILLS',
      sortableIndex: 0,
    });
    const hiddenNow = new Map(stateOf(hid));
    const shown = record(emptyLog(), { editCategory: 'PHONE', set: { hidden: false } }, hiddenNow, ids());
    expect(shown.done).toBe('category-shown');
    expect(fold(hiddenNow, shown.log).entities.get('PHONE')).toMatchObject({
      masterCategoryId: 'BILLS',
      name: 'Phone',
      sortableIndex: 1073741823,
    });
    const undone = toggle(hid.log, hid.entry, synced, ids())!;
    expect(fold(synced, undone.log).entities.get('PHONE')).toMatchObject({ masterCategoryId: 'BILLS', name: 'Phone' });
  });

  it('hides a master category with its categories, deleting the master as desktop does; showing one brings it back', () => {
    const hid = record(emptyLog(), { editGroup: 'BILLS', set: { hidden: true } }, synced, ids());
    expect(hid.done).toBe('group-hidden');
    const e = stateOf(hid);
    expect(e.get('BILLS')?.isTombstone).toBe(true);
    expect(e.get('RENT')).toMatchObject({ masterCategoryId: HIDDEN, name: 'Bills ` Rent ` BILLS', sortableIndex: 0 });
    expect(e.get('PHONE')).toMatchObject({ masterCategoryId: HIDDEN, sortableIndex: 1073741823 });
    const hiddenNow = new Map(e);
    const shown = record(emptyLog(), { editCategory: 'PHONE', set: { hidden: false } }, hiddenNow, ids());
    const s = fold(hiddenNow, shown.log).entities;
    expect(s.get('BILLS')?.isTombstone).toBe(false);
    expect(s.get('PHONE')).toMatchObject({ masterCategoryId: 'BILLS', name: 'Phone', sortableIndex: 0 });
    // Undone, the whole master category comes back with both, last fact first.
    const undone = toggle(hid.log, hid.entry, synced, ids())!;
    const u = fold(synced, undone.log).entities;
    expect(u.get('BILLS')?.isTombstone).toBeFalsy();
    expect(u.get('RENT')?.masterCategoryId).toBe('BILLS');
    // Undone once sent, the master category comes back before its categories return to it.
    const late = toggle({ ...hid.log, steps: [] }, hid.entry, hiddenNow, ids())!;
    expect(late.refused).toBeUndefined();
    const l = fold(hiddenNow, late.log).entities;
    expect(l.get('BILLS')?.isTombstone).toBe(false);
    expect(['RENT', 'PHONE'].map((id) => l.get(id)?.masterCategoryId)).toEqual(['BILLS', 'BILLS']);
    expect(l.get('RENT')?.name).toBe('Rent');
  });

  it('deletes a category with its month rows, and a master category with its categories, for good', () => {
    const del = record(emptyLog(), { deleteCategory: 'PHONE' }, synced, ids());
    expect(del.done).toBe('category-deleted');
    expect(stateOf(del).get('PHONE')?.isTombstone).toBe(true);
    expect(stateOf(del).get('MCB/2026-01/PHONE')?.isTombstone).toBe(true);
    expect(toggle({ ...del.log, steps: [] }, del.entry, new Map(stateOf(del)), ids())?.refused).toBe(true);
    const group = stateOf(record(emptyLog(), { deleteGroup: 'BILLS' }, synced, ids()));
    expect(['BILLS', 'RENT', 'PHONE', 'MCB/2026-01/PHONE'].map((id) => group.get(id)?.isTombstone)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('moves a category within or between master categories, and a master category among the budget’s', () => {
    const top = record(emptyLog(), { moveCategory: 'PHONE', masterId: 'BILLS', before: 'RENT' }, synced, ids());
    expect(stateOf(top).get('PHONE')?.sortableIndex).toBe(-1073741824);
    const across = record(emptyLog(), { moveCategory: 'RENT', masterId: 'FUN', before: null }, synced, ids());
    expect(stateOf(across).get('RENT')).toMatchObject({ masterCategoryId: 'FUN', sortableIndex: 1073741823 });
    const first = record(emptyLog(), { moveGroup: 'FUN', before: 'BILLS' }, synced, ids());
    expect(stateOf(first).get('FUN')?.sortableIndex).toBe(1744830463);
    expect(record(emptyLog(), { moveCategory: 'RENT', masterId: 'BILLS', before: 'PHONE' }, synced, ids()).entry).toBe(
      '',
    );
  });

  it('keeps moves and renames out of the history, and out of its fifty places', () => {
    const moved = record(emptyLog(), { moveCategory: 'PHONE', masterId: 'BILLS', before: 'RENT' }, synced, ids());
    // Still a change to the budget, and undoable by the entry it names; just not listed.
    expect(moved.log.acts.map((a) => a.label)).toEqual(['']);
    expect(moved.log.steps).toHaveLength(1);
    for (const change of [
      { editCategory: 'GAMES', set: { name: 'Play' } },
      { editGroup: 'FUN', set: { name: 'Wants' } },
    ] as const) {
      expect(record(emptyLog(), change, synced, ids()).log.acts.map((a) => a.label)).toEqual(['']);
    }
    // A change the history does list, made first, stays in it however many moves follow.
    const renamed = record(emptyLog(), { editCategory: 'GAMES', set: { hidden: true } }, synced, ids());
    expect(renamed.log.acts[0].label).not.toBe('');
    let log = renamed.log;
    for (let i = 0; i < 80; i++)
      log = record(
        log,
        { moveCategory: i % 2 ? 'PHONE' : 'RENT', masterId: 'BILLS', before: i % 2 ? 'RENT' : null },
        synced,
        ids(),
      ).log;
    // Once nothing is waiting on the steps, only the window keeps a change: the hiding is still in it, 81 moves later.
    log = record(
      { ...log, steps: [] },
      { moveCategory: 'PHONE', masterId: 'BILLS', before: 'RENT' },
      synced,
      ids(),
    ).log;
    expect(log.acts.filter((a) => a.label).map((a) => a.label)).toEqual([renamed.log.acts[0].label]);
  });

  describe('hiding with the money moved back', () => {
    const budgeted = (state: ReadonlyMap<string, Entity>, id: string, month = '2026-01') =>
      state.get(`MCB/${month}/${id}`)?.budgeted;
    const hide = {
      editCategory: 'PHONE',
      set: { hidden: true },
      release: { month: '2026-01', amounts: { PHONE: 15 } },
    };

    it('hides it and takes the money off its budgeted, as one change undone at once', () => {
      const out = record(emptyLog(), hide, synced, ids());
      expect(out.done).toBe('category-hidden');
      expect(budgeted(stateOf(out), 'PHONE')).toBe(5);
      expect(stateOf(out).get('PHONE')).toMatchObject({ masterCategoryId: HIDDEN });
      const undone = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities;
      expect(budgeted(undone, 'PHONE')).toBe(20);
      expect(undone.get('PHONE')).toMatchObject({ masterCategoryId: 'BILLS', name: 'Phone' });
    });

    it('is money moved: an amount another device budgeted meanwhile is kept under it', () => {
      const out = record(emptyLog(), hide, synced, ids());
      const since = new Map(synced);
      since.set('MCB/2026-01/PHONE', { ...synced.get('MCB/2026-01/PHONE')!, budgeted: 50 });
      expect(budgeted(fold(since, out.log).entities, 'PHONE')).toBe(35);
    });

    it('goes below zero in a month where the money was carried in, not budgeted', () => {
      const out = record(emptyLog(), { ...hide, release: { month: '2026-02', amounts: { PHONE: 15 } } }, synced, ids());
      expect(budgeted(stateOf(out), 'PHONE', '2026-02')).toBe(-15);
      expect(budgeted(stateOf(out), 'PHONE')).toBe(20);
    });

    it('takes nothing from a category it is not hiding, and nothing for an amount that is none', () => {
      const out = record(
        emptyLog(),
        { ...hide, release: { month: '2026-01', amounts: { RENT: 9, PHONE: Number.NaN } } },
        synced,
        ids(),
      );
      expect(budgeted(stateOf(out), 'RENT')).toBeUndefined();
      expect(budgeted(stateOf(out), 'PHONE')).toBe(20);
    });

    it('hides a group with the money of each of its categories', () => {
      const out = record(
        emptyLog(),
        { editGroup: 'BILLS', set: { hidden: true }, release: { month: '2026-01', amounts: { PHONE: 20, RENT: 4 } } },
        synced,
        ids(),
      );
      expect(out.done).toBe('group-hidden');
      expect([budgeted(stateOf(out), 'PHONE'), budgeted(stateOf(out), 'RENT')]).toEqual([0, -4]);
    });
  });
});
