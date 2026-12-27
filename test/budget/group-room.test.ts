// A group goes before the budget's first. Where no index is free there, desktop renumbers its list to make room
// and so does Dollar Duty: the group used to be set aside for good, never shown.
import { describe, expect, it } from 'vitest';
import { apply, emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record } from '../../src/engine/budget/changes/record';
import { readBudget } from '../../src/engine/budget/view/view';
import { makeRoom } from '../../src/engine/core/room';
import type { Entity } from '../../src/engine/sync';
import { Replica } from '../../src/engine/sync';
import { ORIGIN_MONTH } from '../support/origin';

const HIDDEN = 'MasterCategory/__Hidden__';
const budget = (...groups: [string, number][]) =>
  new Map<string, Entity>(
    [
      { entityType: 'masterCategory', entityId: HIDDEN, name: 'Hidden Categories', sortableIndex: -1073741824 },
      ...groups.map(([entityId, sortableIndex]) => ({
        entityType: 'masterCategory',
        entityId,
        name: entityId,
        type: 'OUTFLOW',
        sortableIndex,
      })),
      { entityType: 'monthlyBudget', entityId: 'MB/2026-01', month: '2026-01-01' },
    ].map((e) => [e.entityId, e as unknown as Entity]),
  );
let n = 0;
const ids: Ids = { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
const names = (entities: Map<string, Entity>) =>
  readBudget(entities, undefined, {}, ORIGIN_MONTH).groups.map((g) => g.name);

describe('room for a group', () => {
  // Budgets imported before 22 December 2026 have their first group right after desktop's last built-in one (1610612735).
  const tight = budget(['Family', 1610612736], ['Bills', 1917396113]);

  it('is made where the first group leaves none, moving no group of the budget', () => {
    const added = record(emptyLog(), { addGroup: { name: 'Savings' } }, tight, ids);
    expect(apply(new Replica({ device: 'phone' }, tight), added.log)).toEqual(['sent']);
    const after = fold(tight, added.log).entities;
    expect(names(after)).toEqual(['Savings', 'Family', 'Bills']);
    expect(after.get('Family')?.sortableIndex).toBe(1610612736);
  });

  it('is made again and again, each group first', () => {
    let entities: Map<string, Entity> = tight;
    const expected = ['Family', 'Bills'];
    for (let i = 0; i < 80; i++) {
      const added = record(emptyLog(), { addGroup: { name: `G${i}` } }, entities, ids);
      entities = new Map(fold(entities, added.log).entities);
      expected.unshift(`G${i}`);
      expect(names(entities)).toEqual(expected);
    }
  });

  it('is made for a group moved to the top, or between two that touch', () => {
    const top = record(emptyLog(), { moveGroup: 'Bills', before: 'Family' }, tight, ids);
    expect(top.done).toBe('group-moved');
    expect(names(new Map(fold(tight, top.log).entities))).toEqual(['Bills', 'Family']);
    const touching = budget(['A', 1700000000], ['B', 1700000001], ['C', 1900000000]);
    const between = record(emptyLog(), { moveGroup: 'C', before: 'B' }, touching, ids);
    expect(between.done).toBe('group-moved');
    expect(names(new Map(fold(touching, between.log).entities))).toEqual(['A', 'C', 'B']);
  });

  it('keeps the list in order and leaves a gap, wherever it is made', () => {
    for (const list of [
      [-1073741824, 0, 1073741823, 1610612735, 1610612736],
      [-5, -4, -3, 0, 1, 2, 3],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      [2147483640, 2147483641, 2147483642],
    ])
      for (let at = 0; at < list.length - 1; at++) {
        if (list[at] + 1 !== list[at + 1]) continue;
        const out = makeRoom(list, at);
        if (!out) throw new Error(`no room in ${list} at ${at}`);
        expect(out.every((x, i) => i === 0 || out[i - 1] < x)).toBe(true);
        expect(out[at + 1] - out[at]).toBeGreaterThan(1);
      }
  });
});
