import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SyncDiff } from '../../src/engine/sync/formats';
import { knowledgeOf } from '../../src/engine/sync/merge';
import { childlessKey, CURRENT_DATA_VERSION, type Entity } from '../../src/engine/sync/model';
import { FormatVersionTooHighError, planImport, Replica, type ImportReport } from '../../src/engine/sync/replica';
import { formatVV, parseVV } from '../../src/engine/sync/vv';

const vv = (text: string) => parseVV(text) ?? new Map<string, number>();

/** An entity with only what its test is about. */
const entity = (entityId: string, entityVersion: string, rest: Partial<Entity> = {}): Entity => ({
  entityId,
  entityType: 'transaction',
  entityVersion,
  ...rest,
});

const diff = (start: string, end: string, items: Entity[], rest: Partial<SyncDiff> = {}): SyncDiff => ({
  dataVersion: '4.2',
  shortDeviceId: 'B',
  deviceGUID: 'guid',
  startVersion: vv(start),
  endVersion: vv(end),
  items,
  extra: {},
  ...rest,
});

/** A device that has done its first import, holding these entities. */
function replica(
  device: string,
  knowledge: string,
  entities: Entity[] = [],
  childless?: Map<string, boolean>,
): Replica {
  const r = new Replica({ device, childless }, new Map(entities.map((e) => [e.entityId, e])), vv(knowledge));
  r.importDiffs([]);
  return r;
}

/** All that a replica holds, as plain data. */
const stateOf = (r: Replica) =>
  structuredClone({
    entities: [...r.entities],
    knowledge: [...r.knowledge],
    lastPublished: r.lastPublished && [...r.lastPublished],
    changed: [...r.changed],
    childless: [...r.childless],
    highest: r.highestDataVersionImported,
    stamped: r.stampedByImport,
  });

const memos = (r: Replica) => Object.fromEntries([...r.entities].map(([id, e]) => [id, e.memo]));

describe('which diffs can be taken in', () => {
  const plan = (knowledge: string, ...names: [string, string][]) => {
    const result = planImport(
      vv(knowledge),
      names.map(([start, end], ref) => ({ name: { start: vv(start), end: vv(end), device: 'B' }, ref })),
    );
    return [result.canImport, result.cantImport, result.alreadyKnown].map((list) => list.map((c) => c.ref));
  };

  it('skips one whose end is known', () => {
    expect(plan('A-1,B-5', ['A-1,B-2', 'A-1,B-5'])).toEqual([[], [], [0]]);
  });

  it('takes one whose start is known, and holds back one with something missing before it', () => {
    expect(plan('A-1', ['A-1', 'A-1,B-2'], ['A-1,B-3', 'A-1,B-4'])).toEqual([[0], [1], []]);
  });

  it('goes over them again until a pass adds none, and keeps the order they were chosen in', () => {
    expect(plan('A-1', ['A-1,B-4', 'A-1,B-6'], ['A-1,B-2', 'A-1,B-4'], ['A-1', 'A-1,B-2'], ['A-1', 'A-1,C-1'])).toEqual(
      [[2, 3, 1, 0], [], []],
    );
  });

  it('lets one chosen serve the next in the same pass', () => {
    expect(plan('', ['', 'B-1'], ['C-1', 'C-2'], ['B-1', 'B-2,C-1'])).toEqual([[0, 2, 1], [], []]);
  });

  it('counts as known only what the budget knew before this round', () => {
    expect(plan('A-1', ['A-1', 'A-1,B-9'], ['A-1', 'A-1,B-2'])).toEqual([[0, 1], [], []]);
  });
});

describe('taking diffs in: refusing', () => {
  const refuses = (diffs: SyncDiff[], error?: typeof FormatVersionTooHighError) => {
    const r = replica('A', 'A-1', [entity('x', 'A-1', { memo: 'mine' })]);
    r.write('x', { memo: 'edited' });
    const before = stateOf(r);
    expect(() => r.importDiffs(diffs)).toThrow(error);
    expect(stateOf(r)).toEqual(before);
  };

  it('refuses all when the highest data version is above what this device reads', () => {
    refuses(
      [diff('A-1', 'A-1,B-1', [entity('y', 'B-1')]), diff('A-1', 'A-1,B-2', [], { dataVersion: '4.10' })],
      FormatVersionTooHighError,
    );
    const r = new Replica({ device: 'A', maxDataVersion: '4.10' });
    r.importDiffs([diff('', 'B-1', [], { dataVersion: '4.10' })]);
    expect(r.highestDataVersionImported).toBe('4.10');
  });

  it('refuses an item with no entityId, in a child list too', () => {
    refuses([diff('A-1', 'A-1,B-1', [entity('y', 'B-1'), { entityType: 'payee' } as Entity])]);
    refuses([
      diff('A-1', 'A-1,B-1', [entity('p', 'B-1', { entityType: 'payee', locations: [{ entityType: 'location' }] })]),
    ]);
  });

  it('leaves nothing behind when an unreadable stamp turns up halfway', () => {
    refuses([diff('A-1', 'A-1,B-2', [entity('y', 'B-1'), entity('x', 'nonsense')])]);
  });

  it('needs someone to say what a writer had seen', () => {
    expect(() => knowledgeOf(entity('x', 'A-1', { madeWithKnowledge: null }), null)).toThrow();
    expect(knowledgeOf(entity('x', 'A-1'), vv('A-4'))).toEqual(vv('A-4'));
    expect(knowledgeOf(entity('x', 'A-1', { madeWithKnowledge: 'A-2' }), vv('A-4'))).toEqual(vv('A-2'));
  });
});

describe('taking diffs in: one version against the budget', () => {
  it('creates what is not there, as it came, on a copy of its own', () => {
    const r = replica('A', 'A-1');
    const item = entity('x', 'B-1', { memo: 'new', isTombstone: true });
    const report = r.importDiffs([diff('A-1', 'A-1,B-1', [item])]);
    expect(r.entities.get('x')).toEqual({ ...item, madeWithKnowledge: null });
    expect(report).toEqual({
      imported: 1,
      created: ['x'],
      overwritten: [],
      conflicts: [],
      aggregateArrays: [],
    } satisfies ImportReport);
    r.write('x', { memo: 'changed' });
    expect(item.memo).toBe('new');
    expect(item).not.toHaveProperty('madeWithKnowledge');
  });

  it('writes a newer one over the local one, leaving properties it lacks', () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1', { memo: 'old', flag: 'Red' })]);
    const object = r.entities.get('x');
    const report = r.importDiffs([
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'new', madeWithKnowledge: null })]),
    ]);
    expect(r.entities.get('x')).toBe(object);
    expect(object).toEqual(entity('x', 'B-1', { memo: 'new', flag: 'Red', madeWithKnowledge: null }));
    expect(report.overwritten).toEqual(['x']);
    expect(r.changed.size).toBe(0);
  });

  it('leaves the local one when it is newer', () => {
    const r = replica('A', 'A-2,B-1', [entity('x', 'A-2', { memo: 'mine' })]);
    const report = r.importDiffs([diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'theirs', extra: 1 })])]);
    expect(r.entities.get('x')).toEqual(entity('x', 'A-2', { memo: 'mine', madeWithKnowledge: null }));
    expect(report).toMatchObject({ created: [], overwritten: [], conflicts: [] });
  });

  it("goes by the writer's own knowledge before the diff's", () => {
    const r = replica('A', 'A-2', [entity('x', 'A-2', { memo: 'mine' })]);
    // The diff ends knowing A-2, but this version was written before that was known.
    const report = r.importDiffs([
      diff('A-1', 'A-2,B-2', [entity('x', 'B-1', { memo: 'theirs', madeWithKnowledge: 'A-1,B-1' })]),
    ]);
    expect(report.conflicts).toHaveLength(1);
    expect(r.entities.get('x')!.memo).toBe('mine');
  });
});

describe('taking diffs in: concurrent versions', () => {
  const meet = (local: Partial<Entity>, incoming: Partial<Entity>, devices = ['A', 'B']) => {
    const [here, there] = devices;
    const r = replica(here, `${here}-5`, [entity('x', `${here}-5`, { memo: 'local', ...local })]);
    const report = r.importDiffs([
      diff(`${here}-4`, `${here}-4,${there}-3`, [entity('x', `${there}-3`, { memo: 'incoming', ...incoming })]),
    ]);
    return { r, x: r.entities.get('x')!, conflict: report.conflicts[0], report };
  };

  it('the smaller device id wins, and the entity is stamped anew, on either side', () => {
    const a = meet({ mine: 1 }, { theirs: 2 });
    expect(a.conflict).toEqual({ entityId: 'x', local: 'A-5', incoming: 'B-3', kept: true, rule: 'device-order' });
    // The winner is kept as it is; written over the loser, it leaves what only the loser has.
    expect(a.x).toEqual(
      entity('x', 'A-6', { memo: 'local', mine: 1, isResolvedConflict: true, madeWithKnowledge: null }),
    );
    const b = meet({ mine: 1 }, { theirs: 2 }, ['B', 'A']);
    expect(b.conflict).toMatchObject({ kept: false, rule: 'device-order' });
    expect(b.x).toEqual(
      entity('x', 'B-6', { memo: 'incoming', mine: 1, theirs: 2, isResolvedConflict: true, madeWithKnowledge: null }),
    );
    expect(b.report.overwritten).toEqual([]);
  });

  it('between two changes of one device id, the incoming one is taken', () => {
    const unseen = { madeWithKnowledge: 'C-1' };
    const { conflict, x } = meet(unseen, unseen, ['A', 'A']);
    expect(conflict).toMatchObject({ kept: false, rule: 'device-order' });
    expect(x.memo).toBe('incoming');
  });

  it('digits come before letters', () => {
    expect(meet({}, {}, ['A', '0']).x.memo).toBe('incoming');
  });

  it('the only deleted one wins, whatever its device', () => {
    const incoming = meet({ isResolvedConflict: true }, { isTombstone: true });
    expect(incoming.x).toMatchObject({
      isTombstone: true,
      memo: 'incoming',
      entityVersion: 'A-6',
      isResolvedConflict: true,
    });
    expect(incoming.conflict).toMatchObject({ kept: false, rule: 'tombstone' });
    const local = meet({ isTombstone: true }, {}, ['B', 'A']);
    expect(local.x).toMatchObject({ isTombstone: true, memo: 'local' });
    expect(local.conflict).toMatchObject({ kept: true, rule: 'tombstone' });
  });

  it('two deleted ones go by device', () => {
    expect(meet({ isTombstone: true }, { isTombstone: true }).conflict.rule).toBe('device-order');
  });

  it('two settled ones go by device even when one is deleted, with no new stamp', () => {
    const kept = meet({ isResolvedConflict: true }, { isResolvedConflict: true, isTombstone: true });
    expect(kept.conflict).toMatchObject({ kept: true, rule: 'both-resolved' });
    expect(kept.x.entityVersion).toBe('A-5');
    expect(kept.r.changed.size).toBe(0);
    expect(kept.r.stampedByImport).toBe(0);
    const taken = meet({ isResolvedConflict: true }, { isResolvedConflict: true }, ['B', 'A']);
    expect(taken.x).toMatchObject({ entityVersion: 'A-3', memo: 'incoming' });
    expect(taken.r.ownCounter()).toBe(5);
  });

  it('one settled and one not is a conflict like any other', () => {
    expect(meet({}, { isResolvedConflict: true }).conflict.rule).toBe('device-order');
  });
});

describe('taking diffs in: several versions of one entity', () => {
  it('keeps only the newest of versions that follow each other, whatever order they come in', () => {
    const older = diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'older' })]);
    const newer = diff('A-1,B-1', 'A-1,B-1,C-1', [entity('x', 'C-1', { memo: 'newer' })]);
    for (const diffs of [
      [older, newer],
      [newer, older],
    ]) {
      const r = replica('A', 'A-1');
      const report = r.importDiffs(diffs);
      expect(report).toMatchObject({ imported: 2, created: ['x'], overwritten: [], conflicts: [] });
      expect(memos(r)).toEqual({ x: 'newer' });
    }
  });

  it('keeps concurrent ones, and settles them in order of arrival', () => {
    const r = replica('A', 'A-1');
    const report = r.importDiffs([
      diff('A-1', 'A-1,C-1', [entity('x', 'C-1', { memo: 'c' })]),
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'b' })]),
    ]);
    expect(report.created).toEqual(['x']);
    expect(report.conflicts).toEqual([
      { entityId: 'x', local: 'C-1', incoming: 'B-1', kept: false, rule: 'device-order' },
    ]);
    expect(r.entities.get('x')).toMatchObject({ memo: 'b', entityVersion: 'A-2' });
  });

  it('a newcomer drops those it is newer than and stays beside those it is concurrent with', () => {
    const r = replica('A', 'A-1');
    const report = r.importDiffs([
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'b' })]),
      diff('A-1', 'A-1,C-1', [entity('x', 'C-1', { memo: 'c' })]),
      diff('A-1,B-1', 'A-1,B-1,D-1', [entity('x', 'D-1', { memo: 'd' })]),
    ]);
    // B-1 is gone, or it would have won.
    expect(report.conflicts.map((c) => [c.local, c.incoming])).toEqual([['C-1', 'D-1']]);
    expect(memos(r)).toEqual({ x: 'c' });
  });

  it("each step goes by what the one before left, the writer's knowledge included", () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1', { memo: 'a' })]);
    const report = r.importDiffs([
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'b' })]),
      diff('A-1', 'A-1,C-1', [entity('x', 'C-1', { memo: 'c' })]),
    ]);
    // Both are newer than A-1; only once B-1 is in place is C-1 in conflict.
    expect(report.overwritten).toEqual(['x']);
    expect(report.conflicts.map((c) => [c.local, c.incoming, c.kept])).toEqual([['B-1', 'C-1', true]]);
    expect(r.entities.get('x')).toMatchObject({ memo: 'b', madeWithKnowledge: null });
  });

  it('leaves out a newcomer that every kept one is newer than', () => {
    const r = replica('A', 'A-2', [entity('x', 'A-2', { memo: 'a' })]);
    const report = r.importDiffs([
      diff('A-1,B-1', 'A-1,B-1,C-1', [entity('x', 'C-1', { memo: 'c' })]),
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'b' })]),
    ]);
    expect(report.conflicts.map((c) => c.incoming)).toEqual(['C-1']);
  });

  it("a local winner does not take on the loser's knowledge", () => {
    const r = replica('A', 'A-5,C-1', [entity('x', 'A-5', { memo: 'a' })]);
    const report = r.importDiffs([
      diff('A-4', 'A-4,B-3', [entity('x', 'B-3', { memo: 'b' })]),
      diff('A-4', 'A-4,C-2', [entity('x', 'C-1', { memo: 'c', madeWithKnowledge: 'C-1' })]),
    ]);
    // The budget had seen C-1, which B had not.
    expect(report.conflicts.map((c) => c.incoming)).toEqual(['B-3']);
  });

  it('a settled conflict still needs its stamp when a later version is newer', () => {
    const r = replica('A', 'A-2', [entity('x', 'A-2', { memo: 'a' })]);
    const report = r.importDiffs([
      diff('A-1', 'A-1,B-1', [entity('x', 'B-1', { memo: 'b' })]),
      diff('A-2', 'A-2,C-1', [entity('x', 'C-1', { memo: 'c' })]),
    ]);
    expect(report.conflicts).toHaveLength(1);
    expect(report.overwritten).toEqual(['x']);
    expect(r.entities.get('x')).toMatchObject({ memo: 'c', entityVersion: 'A-3', isResolvedConflict: true });
  });
});

describe('taking diffs in: afterwards', () => {
  it('joins the knowledge, and stamps settled conflicts only after that, in the order settled', () => {
    const r = replica('A', 'A-5', [entity('x', 'A-4'), entity('y', 'A-5')]);
    // A diff can know of a later change of ours, as after a restored backup: new numbers must come after it.
    const report = r.importDiffs([
      diff('A-3', 'A-3,B-2', [entity('y', 'B-1'), entity('x', 'B-2')]),
      diff('A-5', 'A-9,C-0', []),
    ]);
    expect(report.conflicts.map((c) => c.entityId)).toEqual(['y', 'x']);
    expect(formatVV(r.knowledge)).toBe('A-11,B-2,C-0');
    expect([r.entities.get('y')!.entityVersion, r.entities.get('x')!.entityVersion]).toEqual(['A-10', 'A-11']);
    expect(r.stampedByImport).toBe(2);
    expect([...r.changed.keys()]).toEqual(['y', 'x']);
    expect(r.changed.get('x')).toBe(r.entities.get('x'));
  });

  it('a first import sets what counts as last published, before settling; later ones leave it', () => {
    const r = new Replica({ device: 'A' }, new Map([['x', entity('x', 'A-5')]]), vv('A-5'));
    expect(r.lastPublished).toBeNull();
    r.importDiffs([diff('A-4', 'A-4,B-1', [entity('x', 'B-1')])]);
    expect(formatVV(r.lastPublished!)).toBe('A-5,B-1');
    expect(r.takeDiffToPublish('g')!.items.map((e) => e.entityVersion)).toEqual(['A-6']);
    r.importDiffs([diff('A-5', 'A-5,B-2', [])]);
    expect(formatVV(r.lastPublished!)).toBe('A-6,B-1');
    const empty = new Replica({ device: 'A' });
    empty.importDiffs([]);
    expect(empty.lastPublished).toEqual(new Map());
  });

  it('remembers the highest data version', () => {
    const r = replica('A', '');
    expect(r.highestDataVersionImported).toBeNull();
    r.importDiffs([diff('', 'B-1', [], { dataVersion: '4.1' }), diff('', 'B-2', [], { dataVersion: null })]);
    expect(r.highestDataVersionImported).toBe('4.1');
    r.importDiffs([diff('', 'B-3', [], { dataVersion: '3.9' })]);
    expect(r.highestDataVersionImported).toBe('4.1');
  });

  it("empties the change list when nothing in it is this device's to publish, but never loses its changes", () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1')]);
    r.changed.set('x', r.entities.get('x')!);
    r.importDiffs([diff('A-1', 'A-1,B-1', [entity('y', 'B-1')])]);
    expect(r.changed.size).toBe(0);
    r.write('x', { memo: 'mine' });
    r.importDiffs([diff('A-1', 'A-1,B-2', [entity('z', 'B-2')])]);
    expect([...r.changed.keys()]).toEqual(['x']);
    // With changes of its own before the import, the list stays, even once another device's version took the place of the last.
    r.importDiffs([diff('A-2', 'A-2,B-3', [entity('x', 'B-3')])]);
    expect([...r.changed.keys()]).toEqual(['x']);
  });
});

describe('child lists', () => {
  const category = (id: string, parent: string | null, version: string, rest: Partial<Entity> = {}) =>
    entity(id, version, { entityType: 'category', masterCategoryId: parent, ...rest });
  const group = (id: string, version: string, rest: Partial<Entity> = {}) =>
    entity(id, version, { entityType: 'masterCategory', ...rest });

  it("found inside a parent, replaces that parent's children of that kind and leaves the property off", () => {
    const r = replica('A', 'A-3', [
      group('g', 'A-1'),
      category('stays', 'g', 'A-2', { memo: 'old', flag: 1 }),
      category('goes', 'g', 'A-3'),
      category('other', 'h', 'A-3'),
      entity('otherKind', 'A-3', { masterCategoryId: 'g' }),
    ]);
    const given = [category('stays', 'g', 'B-1', { memo: 'given' }), category('new', 'g', 'B-2')];
    const report = r.importDiffs([diff('A-3', 'A-3,B-3', [group('g', 'B-3', { subCategories: given })])]);
    expect(report.aggregateArrays).toEqual(['g']);
    expect([...r.entities.keys()].sort()).toEqual(['g', 'new', 'other', 'otherKind', 'stays']);
    expect(r.entities.get('stays')).toEqual(given[0]);
    expect(r.entities.get('new')).toEqual(given[1]);
    expect(r.entities.get('g')).not.toHaveProperty('subCategories');
  });

  it('of none, written as null, empties the parent too', () => {
    const r = replica('A', 'A-2', [group('g', 'A-1'), category('goes', 'g', 'A-2')]);
    r.importDiffs([diff('A-2', 'A-2,B-1', [group('g', 'B-1', { subCategories: null })])]);
    expect([...r.entities.keys()]).toEqual(['g']);
  });

  it('also when the parent is new, and an empty one is remembered', () => {
    const r = replica('A', '');
    const payee = entity('p', 'B-1', {
      entityType: 'payee',
      renameConditions: [],
      locations: [{ entityId: 'l', entityVersion: 'B-1' }],
    });
    const report = r.importDiffs([diff('', 'B-1', [payee])]);
    expect(report.aggregateArrays).toEqual(['p', 'p']);
    expect(r.entities.get('l')).toMatchObject({ entityType: 'location', parentPayeeId: 'p' });
    expect([...r.childless]).toEqual([[childlessKey('p', 'renameConditions'), true]]);
  });

  it('changes nothing when the local parent is newer', () => {
    const r = replica('A', 'A-2,B-1', [group('g', 'A-2'), category('c', 'g', 'A-1')]);
    r.importDiffs([diff('A-1', 'A-1,B-1', [group('g', 'B-1', { subCategories: [] })])]);
    expect(r.entities.has('c')).toBe(true);
    expect(r.entities.get('g')).not.toHaveProperty('subCategories');
  });

  it('a dropped child of our own is not published', () => {
    const r = replica('A', 'A-1', [group('g', 'A-1')]);
    r.write('c', { entityType: 'category', masterCategoryId: 'g' });
    r.importDiffs([diff('A-1', 'A-1,B-1', [group('g', 'B-1', { subCategories: [] })])]);
    expect(r.takeDiffToPublish('guid')!.items).toEqual([]);
  });

  it('a list a child has left is remembered, by an import or an edit, and nothing else is', () => {
    const start = new Map([[childlessKey('q', 'locations'), false]]);
    const r = replica('A', 'A-1', [category('c', 'g', 'A-1'), category('d', 'g', 'A-1')], start);
    r.write('c', { memo: 'not moved' });
    expect([...r.childless]).toEqual([...start]);
    r.write('c', { masterCategoryId: 'h' });
    r.importDiffs([diff('A-3', 'A-3,B-1', [category('c', 'i', 'B-1')])]);
    expect([...r.childless]).toEqual([
      ...start,
      [childlessKey('g', 'subCategories'), true],
      [childlessKey('h', 'subCategories'), true],
    ]);
    expect(start.size).toBe(1);
  });
});

describe("this device's own changes", () => {
  it('writes some properties, with the next number', () => {
    const r = replica('A', 'A-4', [entity('x', 'B-1', { memo: 'old', flag: 1, isResolvedConflict: true })]);
    const x = r.write('x', { memo: 'new', entityId: 'ignored' });
    expect(x).toBe(r.entities.get('x'));
    expect(x).toEqual(entity('x', 'A-5', { memo: 'new', flag: 1, isResolvedConflict: false, madeWithKnowledge: null }));
    expect(r.ownCounter()).toBe(5);
    expect(r.changed.get('x')).toBe(x);
  });

  it('makes an entity, which needs a type', () => {
    const r = replica('A', '');
    expect(() => r.write('x', { memo: 'no type' })).toThrow();
    expect(() => r.delete('x')).toThrow();
    expect(r.ownCounter()).toBe(0);
    expect(r.write('x', { entityType: 'payee', name: 'Shop' })).toEqual({
      entityId: 'x',
      entityType: 'payee',
      name: 'Shop',
      entityVersion: 'A-1',
      isResolvedConflict: false,
      madeWithKnowledge: null,
    });
  });

  it('deletes by marking', () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1', { memo: 'kept' })]);
    expect(r.delete('x')).toMatchObject({ isTombstone: true, memo: 'kept', entityVersion: 'A-2' });
  });

  it('leaves alone a property given as undefined, which no file could tell the others', () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1', { memo: 'kept' })]);
    expect(r.write('x', { memo: undefined }).memo).toBe('kept');
  });

  it('numbers new split lines, then new match halves, then the transaction', () => {
    const r = replica('A', 'A-1');
    const known = { entityId: 's0', entityVersion: 'B-7' };
    const splits = [{ entityId: 's1' }, known, { entityId: 's2', entityVersion: null }];
    const matches = [{ entityId: 'm1' }];
    const x = r.write('x', { entityType: 'transaction', matchedTransactions: matches, subTransactions: splits });
    expect(splits.map((s) => s.entityVersion)).toEqual(['A-2', 'B-7', 'A-3']);
    expect(matches).toEqual([{ entityId: 'm1', entityVersion: 'A-4', isResolvedConflict: false }]);
    expect(x.entityVersion).toBe('A-5');
    expect(x.subTransactions).toBe(splits);
  });

  it('knows when an upload has arrived, not counting numbers that are in no file', () => {
    const r = replica('A', 'A-5,B-3');
    expect(r.uploadArrived({ device: 'A', counter: 5 })).toBe(true);
    expect(r.uploadArrived({ device: 'A', counter: 6 })).toBe(false);
    expect(r.uploadArrived({ device: 'C', counter: 1 })).toBe(false);
    r.stampedByImport = 1;
    expect(r.uploadArrived({ device: 'A', counter: 5 })).toBe(false);
  });
});

describe('a run of changes', () => {
  const setUp = () => {
    const r = replica('A', 'A-3', [
      entity('c', 'A-1', { entityType: 'category', masterCategoryId: 'g', memo: 'old' }),
      entity('x', 'A-2'),
      entity('y', 'A-3'),
    ]);
    r.write('y', { memo: 'before the run' });
    return r;
  };

  it('can be taken back whole, into the same objects', () => {
    const r = setUp();
    const before = stateOf(r);
    const objects = [...r.entities.values()];
    r.checkpoint();
    const line: Partial<Entity> = { entityId: 's' };
    r.write('c', { masterCategoryId: 'h', extra: 1 });
    r.write('y', { memo: 'during' });
    r.delete('x');
    r.write('new', { entityType: 'transaction', subTransactions: [line] });
    r.write('new', { memo: 'again' });
    r.rollback();
    expect(stateOf(r)).toEqual(before);
    expect([...r.entities.values()].every((e, i) => e === objects[i])).toBe(true);
    expect(r.changed.get('y')).toBe(r.entities.get('y'));
    // Its number was taken back, so it must be free to get another.
    expect(line).toEqual({ entityId: 's' });
  });

  it('takes back an import and a publish made during it', () => {
    const r = setUp();
    const before = stateOf(r);
    r.checkpoint();
    r.importDiffs([
      diff('A-1', 'A-1,B-2', [
        entity('y', 'B-1', { memo: 'theirs' }),
        entity('g', 'B-2', { entityType: 'masterCategory', subCategories: [] }),
      ]),
    ]);
    expect(r.entities.has('c')).toBe(false);
    r.takeDiffToPublish('guid');
    r.rollback();
    const after = stateOf(r);
    const sorted = (state: typeof after) => ({ ...state, entities: new Map(state.entities) });
    expect(sorted(after)).toEqual(sorted(before));
  });

  it('puts the number back to what it was, 0 included', () => {
    const r = replica('A', '');
    r.checkpoint();
    r.write('x', { entityType: 'payee' });
    r.rollback();
    expect(r.knowledge).toEqual(new Map([['A', 0]]));
  });

  it('does nothing without a checkpoint, or after a commit or an earlier rollback', () => {
    const r = setUp();
    r.rollback();
    expect(r.entities.get('y')!.memo).toBe('before the run');
    r.checkpoint();
    r.write('x', { memo: 'kept' });
    r.commit();
    r.rollback();
    expect(r.entities.get('x')!.memo).toBe('kept');
    r.checkpoint();
    r.rollback();
    r.write('x', { memo: 'later' });
    r.rollback();
    expect(r.entities.get('x')!.memo).toBe('later');
  });
});

describe('publishing', () => {
  it('is an error before any import, and gives nothing when the number has not moved', () => {
    expect(() => new Replica({ device: 'A' }).takeDiffToPublish('g')).toThrow();
    expect(replica('A', 'A-3').takeDiffToPublish('g')).toBeNull();
  });

  it('runs from the number last published to what the budget knows', () => {
    const r = replica('A', 'B-2');
    r.write('x', { entityType: 'transaction', memo: 'one' });
    r.importDiffs([diff('B-2', 'B-3', [])]);
    const published = r.takeDiffToPublish('guid')!;
    expect(published).toEqual({
      dataVersion: CURRENT_DATA_VERSION,
      shortDeviceId: 'A',
      deviceGUID: 'guid',
      startVersion: vv('A-0,B-3'),
      endVersion: vv('A-1,B-3'),
      extra: {},
      items: [
        entity('x', 'A-1', { memo: 'one', madeWithKnowledge: null, isResolvedConflict: false, isTombstone: false }),
      ],
    });
    expect(published).not.toHaveProperty('publishTime');
    expect(r.changed.size).toBe(0);
    expect(formatVV(r.lastPublished!)).toBe('A-1,B-3');
    expect(r.takeDiffToPublish('guid')).toBeNull();
    r.write('x', { memo: 'two' });
    expect(published.items[0].memo).toBe('one');
    expect(formatVV(published.endVersion)).toBe('A-1,B-3');
    expect(formatVV(r.takeDiffToPublish('guid')!.startVersion)).toBe('A-1,B-3');
  });

  it('holds only what this device stamped, in the order it entered the change list', () => {
    const r = replica('A', '');
    for (const id of ['x', 'y', 'z']) r.write(id, { entityType: 'transaction' });
    r.write('x', { memo: 'again' });
    r.importDiffs([diff('A-4', 'A-4,B-1', [entity('y', 'B-1')])]);
    expect(r.takeDiffToPublish('g')!.items.map((e) => e.entityVersion)).toEqual(['A-4', 'A-3']);
  });

  it('keeps the marks an entity has, and leaves out separate child lists but not split lines', () => {
    const r = replica('A', 'A-1', [entity('x', 'A-1')]);
    r.importDiffs([diff('', 'B-1', [entity('x', 'B-1', { isTombstone: true })])]);
    r.write('g', { entityType: 'masterCategory', name: 'Bills', subCategories: null });
    r.write('t', { entityType: 'transaction', subTransactions: [] });
    const [x, g, t] = r.takeDiffToPublish('g')!.items;
    expect(x).toMatchObject({ isTombstone: true, isResolvedConflict: true });
    expect(g).not.toHaveProperty('subCategories');
    expect(t.subTransactions).toEqual([]);
  });
});

describe('copies', () => {
  it('does not share the entities or knowledge given', () => {
    const given = entity('x', 'A-1');
    const knowledge = vv('A-1');
    const r = new Replica({ device: 'A' }, new Map([['x', given]]), knowledge);
    r.write('x', { memo: 'mine' });
    expect(given).not.toHaveProperty('memo');
    expect(formatVV(knowledge)).toBe('A-1');
  });

  it('a clone is the same and independent, without the run under way', () => {
    const r = replica(
      'A',
      'A-1',
      [entity('x', 'A-1', { subTransactions: [{ entityId: 's' }] })],
      new Map([['k', true]]),
    );
    r.importDiffs([diff('', 'B-1', [entity('x', 'B-1')])]);
    r.checkpoint();
    r.write('y', { entityType: 'payee' });
    const before = stateOf(r);
    const copy = r.clone();
    expect(stateOf(copy)).toEqual(before);
    expect(copy.changed.get('y')).toBe(copy.entities.get('y'));
    copy.rollback();
    expect(stateOf(copy)).toEqual(before);
    copy.write('y', { memo: 'copy' });
    copy.write('x', { subTransactions: copy.entities.get('x')!.subTransactions });
    copy.childless.set('other', true);
    copy.takeDiffToPublish('g');
    expect(stateOf(r)).toEqual(before);
  });
});

describe('any three devices', () => {
  const DEVICES = ['A', 'B', '0'];
  type Step = {
    device: number;
    id: string;
    action: 'write' | 'delete' | 'publish' | 'import';
    memo: number;
    parent: string;
    order: number[];
  };
  const step: fc.Arbitrary<Step> = fc.record({
    device: fc.nat(2),
    id: fc.constantFrom('x', 'y', 'z'),
    memo: fc.nat(99),
    parent: fc.constantFrom('g', 'h'),
    action: fc.constantFrom('write', 'write', 'delete', 'publish', 'publish', 'import', 'import'),
    order: fc.array(fc.nat(1000), { minLength: 5, maxLength: 5 }),
  });
  /** As it would be after going through a file. */
  const throughFile = (d: SyncDiff): SyncDiff => ({ ...d, items: JSON.parse(JSON.stringify(d.items)) as Entity[] });

  function simulate(steps: Step[]) {
    const files: SyncDiff[] = [];
    const devices = DEVICES.map((device) => replica(device, ''));
    let conflicts = 0;
    const publish = (r: Replica) => {
      const made = r.takeDiffToPublish('guid');
      if (made) files.push(throughFile(made));
      return made !== null;
    };
    const take = (r: Replica, order: number[]) => {
      const shuffled = files
        .map((d, i) => ({ d, key: (order[i % order.length] * (i + 7)) % 101 }))
        .sort((a, b) => a.key - b.key);
      const plan = planImport(
        r.knowledge,
        shuffled.map(({ d }) => ({
          name: { start: d.startVersion, end: d.endVersion, device: d.shortDeviceId },
          ref: d,
        })),
      );
      expect(plan.cantImport).toEqual([]);
      conflicts += r.importDiffs(plan.canImport.map((c) => c.ref)).conflicts.length;
    };
    for (const { device, id, action, memo, parent, order } of steps) {
      const r = devices[device];
      if (action === 'write')
        r.write(id, { entityType: 'category', memo, masterCategoryId: parent, isTombstone: false });
      if (action === 'delete' && r.entities.has(id)) r.delete(id);
      if (action === 'publish') publish(r);
      if (action === 'import') take(r, order);
    }
    // Then everyone exchanges everything, each in an order of its own, until nobody has anything to say.
    let rounds = 0;
    for (let busy = true; busy; rounds++) {
      expect(rounds).toBeLessThan(10);
      busy = devices.map(publish).some(Boolean);
      for (const [i, r] of devices.entries()) take(r, [3 + i, 50 - i, 17 * (i + 1)]);
      busy ||= devices.some((r) => r.changed.size > 0);
    }
    return { devices, conflicts };
  }

  it('reach the same entities, stamps and marks included, however their diffs are ordered', () => {
    let conflicts = 0;
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 40 }), (steps) => {
        const result = simulate(steps);
        conflicts += result.conflicts;
        const [first, ...others] = result.devices.map((r) => new Map(r.entities));
        for (const other of others) expect(other).toEqual(first);
        const [knowledge, ...rest] = result.devices.map((r) => formatVV(r.knowledge));
        for (const other of rest) expect(other).toBe(knowledge);
      }),
      { numRuns: 1000 },
    );
    // Else this would have tested nothing.
    expect(conflicts).toBeGreaterThan(1000);
  });
});

describe('a big budget', () => {
  it('edits and imports by looking up what they touch, not by going through all entities', () => {
    const r = replica(
      'A',
      'A-1',
      Array.from({ length: 1000 }, (_, i) => entity(`e${i}`, 'A-1')),
    );
    const all = r.entities;
    let walked = 0;
    for (const method of ['values', 'keys', 'entries', 'forEach', Symbol.iterator] as const) {
      const original = all[method] as (...args: unknown[]) => unknown;
      Object.defineProperty(all, method, {
        value: (...args: unknown[]) => {
          walked++;
          return original.apply(all, args);
        },
      });
    }
    r.checkpoint();
    r.write('e5', { memo: 'mine' });
    r.write('new', { entityType: 'transaction' });
    r.rollback();
    r.write('e6', { memo: 'mine' });
    r.importDiffs([diff('A-1', 'A-1,B-1', [entity('e6', 'B-1'), entity('e7', 'B-1')])]);
    r.takeDiffToPublish('guid');
    expect(walked).toBe(0);
    expect([...all.keys()]).toHaveLength(1000);
    expect(walked).toBe(1);
  });
});
