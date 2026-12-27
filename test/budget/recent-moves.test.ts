// Recent Moves read from a budget folder's diffs: amounts before proven from the snapshot and the diffs, never guessed.
import { describe, expect, test } from 'vitest';
import { type Move, newMovesCache, publishedAt, recentMoves } from '../../src/engine/budget/session/recent-moves';
import { MemoryIO, serializeFull, type Entity } from '../../src/engine/sync';
import { diffFileName, serializeDiff } from '../../src/engine/sync/formats';
import { parseVV } from '../../src/engine/sync/vv';

const BUDGET = '/YNAB/Moves~1A2B3C4D.ynab4';
const DATA = `${BUDGET}/data1~0F0F0F0F`;
const GUID: Record<string, string> = {
  A: 'AAAAAAAA-0000-0000-0000-000000000001',
  B: 'BBBBBBBB-0000-0000-0000-000000000002',
};

const mcb = (month: string, categoryId: string, budgeted: number, version: string): Entity => ({
  entityId: `MCB/${month}/${categoryId}`,
  entityType: 'monthlyCategoryBudget',
  entityVersion: version,
  categoryId,
  parentMonthlyBudgetId: `MB/${month}`,
  budgeted,
  overspendingHandling: null,
  note: null,
  isTombstone: false,
});

function device(letter: string, name: string, knowledge: string, full: string | null) {
  return JSON.stringify({
    formatVersion: '1.2',
    deviceGUID: GUID[letter],
    shortDeviceId: letter,
    friendlyName: name,
    YNABVersion: 'Desktop version: YNAB 4 v4.3.857',
    hasFullKnowledge: full != null,
    knowledge,
    knowledgeInFullBudgetFile: full,
    lastDataVersionFullyKnown: '4.2',
    highestDataVersionImported: '4.2',
  });
}

function diff(io: MemoryIO, letter: string, start: string, end: string, publishTime: string, items: Entity[]) {
  const s = parseVV(start) as Map<string, number>;
  const e = parseVV(end) as Map<string, number>;
  const text = serializeDiff(
    {
      dataVersion: '4.2',
      shortDeviceId: letter,
      deviceGUID: GUID[letter],
      startVersion: s,
      endVersion: e,
      publishTime,
      items,
      extra: {},
    },
    0,
  );
  io.files.set(`${DATA}/${GUID[letter]}/${diffFileName(s, e, letter)}`, text);
}

/**
 * Desktop (A) holds a snapshot at A-3,B-1. Then: A moves 30 from Fun to Groceries; the phone (B) adds 30 to Groceries
 * and budgets December for the first time; A takes 100 from Rent while B was away; B puts 50 back; and last, B sets
 * Fun having seen a device (C) whose diffs are gone from the folder.
 */
function fixture(): MemoryIO {
  const io = new MemoryIO();
  io.files.set(
    `${BUDGET}/Budget.ymeta`,
    JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~0F0F0F0F' }),
  );
  io.files.set(`${DATA}/devices/A.ydevice`, device('A', 'Office desktop', 'A-6,B-4', 'A-3,B-1'));
  io.files.set(`${DATA}/devices/B.ydevice`, device('B', 'Phone', 'A-6,B-5,C-2', null));
  const snapshot = new Map<string, Entity>(
    [
      {
        entityId: 'MB/2026-11',
        entityType: 'monthlyBudget',
        entityVersion: 'A-1',
        month: '2026-11-01',
        isTombstone: false,
      },
      mcb('2026-11', 'groceries', 100, 'A-2'),
      mcb('2026-11', 'fun', 50, 'A-3'),
      mcb('2026-11', 'rent', 1000, 'B-1'),
    ].map((e) => [e.entityId, e]),
  );
  io.files.set(`${DATA}/${GUID.A}/Budget.yfull`, serializeFull(snapshot, 'A-3,B-1'));
  diff(io, 'A', 'A-3,B-1', 'A-5,B-1', 'Tue Nov 24 10:00:00 GMT+0530 2026', [
    mcb('2026-11', 'groceries', 130, 'A-4'),
    mcb('2026-11', 'fun', 20, 'A-5'),
  ]);
  diff(io, 'B', 'A-5,B-1', 'A-5,B-3', 'Tue Nov 24 12:00:00 GMT+0530 2026', [
    mcb('2026-11', 'groceries', 160, 'B-2'),
    mcb('2026-12', 'groceries', 25, 'B-3'),
  ]);
  diff(io, 'A', 'A-5,B-1', 'A-6,B-1', 'Wed Nov 25 09:00:00 GMT+0530 2026', [mcb('2026-11', 'rent', 900, 'A-6')]);
  diff(io, 'B', 'A-6,B-3', 'A-6,B-4', 'Thu Nov 26 09:00:00 GMT+0530 2026', [mcb('2026-11', 'rent', 950, 'B-4')]);
  diff(io, 'B', 'A-6,B-4,C-2', 'A-6,B-5,C-2', 'Fri Nov 27 09:00:00 GMT+0530 2026', [mcb('2026-11', 'fun', 70, 'B-5')]);
  return io;
}

const brief = (m: Move) =>
  m.kind === 'moved'
    ? `${m.month} moved ${m.amount} ${m.from}→${m.categoryId}`
    : m.kind === 'assigned'
      ? `${m.month} ${m.categoryId} ${m.before}→${m.after} (${m.amount})`
      : `${m.month} ${m.categoryId} set ${m.after}`;

describe('recentMoves', () => {
  test('lists every device’s moves, newest first, with amounts before only where proven', async () => {
    const got = await recentMoves(fixture(), BUDGET, 2);
    expect(got.moves.map(brief)).toEqual([
      // C's diffs are gone: what B had of Fun may have come from C, so only the new amount is said.
      '2026-11 fun set 70',
      // B knew of A's change to Rent, so it went from 900.
      '2026-11 rent 900→950 (50)',
      // A's own snapshot had Rent at 1000.
      '2026-11 rent 1000→900 (-100)',
      // Nothing of December existed before: from 0.
      '2026-12 groceries 0→25 (25)',
      // B saw A's 130, not the snapshot's 100.
      '2026-11 groceries 130→160 (30)',
      // Opposite changes of one size in one diff are one move.
      '2026-11 moved 30 fun→groceries',
    ]);
    expect(got.moves[0]).toMatchObject({ device: 'B', deviceName: 'Phone', at: Date.parse('2026-11-27T03:30:00Z') });
    expect(got.moves.at(-1)).toMatchObject({ device: 'A', deviceName: 'Office desktop' });
    expect(got).toMatchObject({ unreadable: 0, noSnapshot: false });
  });

  test('reads the folder without writing to it', async () => {
    const io = fixture();
    const before = io.snapshot();
    await recentMoves(io, BUDGET, 2);
    expect(io.snapshot()).toEqual(before);
  });

  test('without the snapshot, a change whose prior version only the snapshot held is only "set to"', async () => {
    const io = fixture();
    io.files.delete(`${DATA}/${GUID.A}/Budget.yfull`);
    const got = await recentMoves(io, BUDGET, 2);
    expect(got.noSnapshot).toBe(true);
    expect(got.moves.map(brief)).toEqual([
      '2026-11 fun set 70',
      '2026-11 rent 900→950 (50)',
      '2026-11 rent set 900',
      '2026-12 groceries set 25',
      '2026-11 groceries 130→160 (30)',
      '2026-11 fun set 20',
      '2026-11 groceries set 130',
    ]);
  });

  test('a missing diff in the middle of a device’s run makes what came before it unprovable', async () => {
    const io = fixture();
    const name = `${DATA}/${GUID.A}/${diffFileName(parseVV('A-3,B-1') as Map<string, number>, parseVV('A-5,B-1') as Map<string, number>, 'A')}`;
    io.files.delete(name);
    const got = await recentMoves(io, BUDGET, 2);
    // B's Groceries change: the version B saw (A-4) is gone, so it is only "set to"; Rent's chain is whole.
    expect(got.moves.map(brief)).toEqual([
      '2026-11 fun set 70',
      '2026-11 rent 900→950 (50)',
      '2026-11 rent set 900',
      '2026-12 groceries set 25',
      '2026-11 groceries set 160',
    ]);
  });

  test('two concurrent versions both known to the writer: which it saw is not proven', async () => {
    const io = fixture();
    // A and B both change Fun without seeing each other; then B, knowing both, changes it again.
    diff(io, 'A', 'A-6,B-1', 'A-7,B-1', 'Fri Nov 27 10:00:00 GMT+0530 2026', [mcb('2026-12', 'fun', 10, 'A-7')]);
    diff(io, 'B', 'A-6,B-5,C-2', 'A-6,B-6,C-2', 'Fri Nov 27 10:00:00 GMT+0530 2026', [
      mcb('2026-12', 'fun', 12, 'B-6'),
    ]);
    diff(io, 'B', 'A-7,B-6,C-2', 'A-7,B-7,C-2', 'Fri Nov 27 11:00:00 GMT+0530 2026', [
      mcb('2026-12', 'fun', 15, 'B-7'),
    ]);
    io.files.set(`${DATA}/devices/A.ydevice`, device('A', 'Office desktop', 'A-7,B-4', 'A-3,B-1'));
    const got = await recentMoves(io, BUDGET, 2);
    expect(got.moves.slice(0, 3).map(brief)).toEqual([
      '2026-12 fun set 15',
      '2026-12 fun set 12',
      '2026-12 fun 0→10 (10)',
    ]);
  });

  test('a half-written diff is left out, counted, and read again next time', async () => {
    const io = fixture();
    const name = `${DATA}/${GUID.B}/${diffFileName(parseVV('A-6,B-4,C-2') as Map<string, number>, parseVV('A-6,B-5,C-2') as Map<string, number>, 'B')}`;
    const whole = io.files.get(name) as string;
    io.files.set(name, whole.slice(0, 40));
    const cache = newMovesCache();
    const first = await recentMoves(io, BUDGET, 2, cache);
    expect(first.unreadable).toBe(1);
    expect(first.moves.map(brief)[0]).toBe('2026-11 rent 900→950 (50)');
    io.files.set(name, whole);
    const again = await recentMoves(io, BUDGET, 2, cache);
    expect(again.unreadable).toBe(0);
    expect(again.moves.map(brief)[0]).toBe('2026-11 fun set 70');
  });

  test('amounts are counted in whole minor units', async () => {
    const io = fixture();
    diff(io, 'A', 'A-6,B-4', 'A-8,B-4', 'Sat Nov 28 09:00:00 GMT+0530 2026', [
      mcb('2026-11', 'rent', 949.9, 'A-7'),
      mcb('2026-11', 'groceries', 160.1, 'A-8'),
    ]);
    io.files.set(`${DATA}/devices/A.ydevice`, device('A', 'Office desktop', 'A-8,B-4', 'A-3,B-1'));
    const got = await recentMoves(io, BUDGET, 2);
    expect(brief(got.moves[0])).toBe('2026-11 moved 0.1 rent→groceries');
  });
});

describe('publishedAt', () => {
  test('reads desktop’s ActionScript dates, and ISO times', () => {
    expect(publishedAt('Sun Oct 18 16:58:44 GMT+0530 2026')).toBe(Date.parse('2026-10-18T11:28:44Z'));
    expect(publishedAt('Mon Jan 5 08:00:00 GMT-0800 2026')).toBe(Date.parse('2026-01-05T16:00:00Z'));
    expect(publishedAt('2026-11-27T10:00:00.000Z')).toBe(Date.parse('2026-11-27T10:00:00Z'));
    expect(publishedAt('yesterday')).toBeNull();
    expect(publishedAt(null)).toBeNull();
  });
});
