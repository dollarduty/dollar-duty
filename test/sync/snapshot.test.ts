// This device's own Budget.yfull and the old diffs it lets go (src/engine/sync/snapshot.ts): the file is the
// one desktop wrote at the same knowledge, the device file names it only after it is there, and the clean-up keeps
// desktop's thresholds.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareFullFiles, fullFileById as byId } from '../../harness/compare';
import { cases, copyInput, newTemp, overlayAfter, readTree } from '../../harness/golden-cases';
import { adoptDevice, exchange, type MemoryIO, ReplacedError, Replica } from '../../src/engine/sync';
import { readFolder, snapshotCandidates } from '../../src/engine/sync/folder-state';
import { loadReplica } from '../../src/engine/sync/load';
import { MemoryIO as Memory } from '../../src/engine/sync/memory-io';
import { type Entity, parseFull, serializeFull } from '../../src/engine/sync/model';
import type { Device } from '../../src/engine/sync/publish';
import { listArchives } from '../../src/engine/sync/archive';
import { CLEANUP, cleanUpDiffs, diffsToDelete, saveSnapshot } from '../../src/engine/sync/snapshot';
import { readZip, writeZip } from '../../src/engine/sync/zip';
import { formatVV, parseVV } from '../../src/engine/sync/vv';
import { BUDGET, DATA, DESKTOP, loadFixture } from '../support/fixture';

const ROOT = '/YNAB/b.ynab4';
/** A load that started from a full file this code holds whole. */
const WHOLE = { snapshotRootKeys: [], snapshotDataVersion: '4.2', snapshotRewrite: [], import: null };
const fresh = () => ({
  deviceGUID: null,
  newDeviceGUID: 'BBBBBBBB-0000-4000-8000-000000000001',
  friendlyName: 'My iPhone',
});
const files = (io: MemoryIO, under: string) => [...io.files.keys()].filter((p) => p.startsWith(under));

describe('the full file, against the ones desktop wrote', () => {
  it('is what desktop wrote at the same knowledge, for every golden case where desktop took in diffs', async () => {
    let compared = 0;
    for (const c of cases()) {
      const dir = join(newTemp(`${c.name}-snapshot`), 'b.ynab4');
      copyInput(c, dir);
      const input = new Map([...readTree(dir)].map(([p, t]) => [`${ROOT}/${p}`, t]));
      if (!overlayAfter(c, dir)) continue;
      const io = new Memory(new Map([...readTree(dir)].map(([p, t]) => [`${ROOT}/${p}`, t])));
      const state = await readFolder(io, ROOT);
      const start = [...input].filter(([p]) => p.endsWith('/Budget.yfull')).map(([, t]) => parseFull(t));
      start.sort((a, b) => (parseVV(a.knowledge)?.size ?? 0) - (parseVV(b.knowledge)?.size ?? 0));
      for (const [path, text] of io.files) {
        if (!path.endsWith('/Budget.yfull') || input.get(path) === text) continue;
        const wanted = parseFull(text).knowledge;
        const upTo = parseVV(wanted);
        if (!upTo) continue;
        for (const snapshot of start) {
          const { replica, report } = await loadReplica(io, state, { device: 'Z', mode: 'desktop', snapshot, upTo });
          if (formatVV(replica.knowledge) !== formatVV(upTo)) continue;
          const mine = new Memory();
          const me: Device = { deviceGUID: 'MINE', shortDeviceId: 'Z', friendlyName: 'x', fullFile: null };
          const { outcome } = await saveSnapshot(mine, { ...state, dataPath: '/d' }, replica, me, {
            ...report,
            snapshotRewrite: [],
          });
          expect(outcome, `${c.name}: ${path}`).toBe('written');
          const written = mine.files.get('/d/MINE/Budget.yfull') ?? '';
          expect(byId(written), `${c.name}: ${path}`).toEqual(byId(text));
          compared++;
          break;
        }
      }
    }
    // A check that compares nothing proves nothing.
    expect(compared).toBeGreaterThan(5);
  }, 120_000);

  it('notices a changed field (control)', () => {
    const text = JSON.stringify({
      payees: [{ entityId: 'P', entityType: 'payee', name: 'A', renameConditions: null }],
    });
    expect(byId(text.replace('"A"', '"B"'))).not.toEqual(byId(text));
    expect(compareFullFiles(text, text.replace('"A"', '"B"'))).toEqual(['P']);
  });

  it('counts a field that is null in one file and absent in the other, a missing entity and a missing root list; not order', () => {
    const file = (payees: unknown[], more: object = {}) => JSON.stringify({ payees, ...more });
    const p = { entityId: 'P', entityType: 'payee', name: 'A' };
    const q = { entityId: 'Q', entityType: 'payee', name: 'B' };
    expect(compareFullFiles(file([p, q]), file([q, p]))).toEqual([]);
    expect(compareFullFiles(file([p]), file([{ ...p, memo: null }]))).toEqual(['P']);
    expect(compareFullFiles(file([p, q]), file([p]))).toEqual(['root:payees', 'Q']);
    expect(compareFullFiles(file([p]), file([p], { payeeLocations: [] }))).toEqual(['root:payeeLocations']);
    // A split's lines are compared inside their transaction, in any order.
    const t = (lines: unknown[]) =>
      JSON.stringify({ transactions: [{ entityId: 'T', entityType: 'transaction', subTransactions: lines }] });
    const [l1, l2] = [
      { entityId: 'L1', amount: 1 },
      { entityId: 'L2', amount: 2 },
    ];
    expect(compareFullFiles(t([l1, l2]), t([l2, l1]))).toEqual([]);
    expect(compareFullFiles(t([l1, l2]), t([l1, { ...l2, amount: 3 }]))).toEqual(['T']);
    // The one field left out: desktop's own cache, null or 0 in its own files for the same category.
    const c = (cachedBalance: unknown) =>
      JSON.stringify({
        masterCategories: [
          {
            entityId: 'M',
            entityType: 'masterCategory',
            subCategories: [{ entityId: 'C', entityType: 'category', cachedBalance }],
          },
        ],
      });
    expect(compareFullFiles(c(null), c(0))).toEqual([]);
  });
});

describe('the full file, where the entities alone don’t say what desktop wrote', () => {
  const payee = (id: string, more: object = {}) => ({
    entityId: id,
    entityType: 'payee',
    entityVersion: 'A-1',
    name: id,
    ...more,
  });
  const rule = (id: string, parentPayeeId: string) => ({
    entityId: id,
    entityType: 'payeeStringCondition',
    entityVersion: 'A-2',
    parentPayeeId,
    operator: 'Is',
    operand: 'x',
  });
  /** A full file with these payees and every other root list desktop writes, empty. */
  const fullOf = (payees: unknown[]) =>
    JSON.stringify({
      payees,
      transactions: [],
      accounts: [],
      budgetMetaData: null,
      monthlyBudgets: [],
      fileMetaData: { entityType: 'fileMetaData', budgetDataVersion: '4.2', currentKnowledge: 'A-9' },
      masterCategories: [],
      scheduledTransactions: [],
      accountMappings: [],
    });
  const payeesOf = (text: string) =>
    new Map((JSON.parse(text).payees as Entity[]).map((p) => [p.entityId, p.renameConditions]));

  it('writes a list with nothing in it as the file it read had it: [] or null', () => {
    const text = fullOf([
      payee('Had', { isTombstone: true, renameConditions: [], locations: null }),
      payee('Never', { renameConditions: null, locations: null }),
    ]);
    const read = parseFull(text);
    expect(compareFullFiles(serializeFull(read.entities, 'A-9', {}, read.childless), text)).toEqual([]);
    // Without what the file said, a payee's is null: the difference this is here for.
    expect(compareFullFiles(serializeFull(read.entities, 'A-9'), text)).toEqual(['Had']);
  });

  it('leaves [] behind when a rule moves to another payee, written here or taken in from a diff, and null where none ever was', async () => {
    const text = fullOf([
      payee('From', { renameConditions: [rule('R', 'From')], locations: null }),
      payee('To', { renameConditions: null, locations: null }),
    ]);
    const moved = { From: [], To: [expect.objectContaining({ entityId: 'R' })] };
    const written = (r: Replica) => Object.fromEntries(payeesOf(serializeFull(r.entities, 'A-9', {}, r.childless)));
    const start = () => {
      const read = parseFull(text);
      return new Replica({ device: 'B', childless: read.childless }, read.entities, new Map([['A', 9]]));
    };

    const here = start();
    here.write('R', { parentPayeeId: 'To' });
    expect(written(here)).toEqual(moved);

    const there = start();
    there.importDiffs([
      {
        startVersion: new Map([['A', 9]]),
        endVersion: new Map([['A', 10]]),
        dataVersion: '4.2',
        items: [{ ...rule('R', 'To'), entityVersion: 'A-10' }],
      } as never,
    ]);
    expect(written(there)).toEqual(moved);

    // Taken back (a step of the log that was refused), it is as it was.
    const back = start();
    back.checkpoint();
    back.write('R', { parentPayeeId: 'To' });
    back.rollback();
    expect(back.childless.has('From/renameConditions')).toBe(false);
    expect(written(back)).toEqual({ From: [expect.objectContaining({ entityId: 'R' })], To: null });
    // And a copy of the replica keeps what it knew.
    expect(written(here.clone())).toEqual(moved);
  });
});

describe('exchange with snapshot', () => {
  it('writes nothing of the kind unless asked', async () => {
    const io = loadFixture();
    const r = await exchange(
      io,
      BUDGET,
      fresh(),
      (rep) => rep.write('P-1', { entityType: 'payee', name: 'Shop' }),
      () => 0,
    );
    expect(io.files.has(`${DATA}/${r.device.deviceGUID}/Budget.yfull`)).toBe(false);
    expect(r.device.fullFile).toBeNull();
    expect(r.snapshot).toBeNull();
  });

  it('writes the full file, then a device file naming it, and desktop loads from it to the same budget', async () => {
    const io = loadFixture();
    const r = await exchange(
      io,
      BUDGET,
      fresh(),
      (rep) => rep.write('P-1', { entityType: 'payee', name: 'Shop' }),
      () => 0,
      { snapshot: true },
    );
    const full = parseFull(io.files.get(`${DATA}/${r.device.deviceGUID}/Budget.yfull`) ?? '');
    expect(full.knowledge).toBe(r.knowledge);
    expect(r.snapshot).toBe('written');
    expect(r.device.fullFile).toBe(r.knowledge);
    const deviceFile = JSON.parse(io.files.get(`${DATA}/devices/${r.device.shortDeviceId}.ydevice`) ?? '{}');
    expect(deviceFile).toMatchObject({
      hasFullKnowledge: true,
      knowledgeInFullBudgetFile: r.knowledge,
      knowledge: r.knowledge,
    });

    // Desktop's load: ours is now the best full file, and it gives the same budget as the diffs did.
    const state = await readFolder(io, BUDGET);
    const { replica, report } = await loadReplica(io, state, { device: 'Z', mode: 'desktop' });
    expect(report.snapshotDevice).toBe(r.device.shortDeviceId);
    expect(formatVV(replica.knowledge)).toBe(r.knowledge);
    // As a full file, which leaves out what desktop leaves out (an entity from a diff has isTombstone: false, one from a full file none).
    expect(byId(serializeFull(replica.entities, r.knowledge))).toEqual(byId(serializeFull(r.entities, r.knowledge)));

    // Nothing new: the file is not written again.
    const before = io.snapshot();
    const again = await exchange(
      io,
      BUDGET,
      { ...fresh(), deviceGUID: r.device.deviceGUID },
      () => undefined,
      () => 0,
      { snapshot: true },
    );
    expect(again.device.fullFile).toBe(r.knowledge);
    expect(again.snapshot).toBe('same');
    expect(io.snapshot()).toEqual(before);
  });

  it('is never written with changes still to publish', async () => {
    const io = loadFixture();
    const state = await readFolder(io, BUDGET);
    const { replica } = await loadReplica(io, state, { device: 'Z', mode: 'resilient' });
    replica.write('P-2', { entityType: 'payee', name: 'Unsent' });
    await expect(
      saveSnapshot(io, state, replica, { deviceGUID: 'G', shortDeviceId: 'Z', friendlyName: 'x' }, WHOLE),
    ).rejects.toThrow();
    expect(files(io, `${DATA}/G/`)).toEqual([]);
  });
});

describe('a full file is written only when it would be right, and never costs the sync', () => {
  const shop = (rep: { write(id: string, e: Partial<Entity>): unknown }) =>
    void rep.write('P-1', { entityType: 'payee', name: 'Shop' });
  /** The sample budget as loaded, with nothing to publish, and a device to write as. */
  async function loaded(io = loadFixture()) {
    const state = await readFolder(io, BUDGET);
    const { replica, report } = await loadReplica(io, state, { device: 'Z', mode: 'resilient', checkRewrite: true });
    const me: Device = { deviceGUID: 'G', shortDeviceId: 'Z', friendlyName: 'x', fullFile: null };
    return { io, state, replica, report, me };
  }
  const untouched = (io: MemoryIO) => {
    expect(files(io, `${DATA}/G/`)).toEqual([]);
    expect(io.files.has(`${DATA}/devices/Z.ydevice`)).toBe(false);
  };

  it('the load says what the full file it started from holds beyond what this code models', async () => {
    const io = loadFixture();
    const full = `${DESKTOP}/Budget.yfull`;
    io.files.set(
      full,
      JSON.stringify({
        ...JSON.parse(io.files.get(full) ?? '{}'),
        payeeLocations: [{ entityId: 'L', entityType: 'payeeLocation' }],
      }),
    );
    const { report } = await loaded(io);
    expect(report.snapshotRootKeys).toEqual(['payeeLocations']);
    expect(report.snapshotDataVersion).toBe('4.2');
  });

  it('writes nothing when the budget’s full file has a root list this code does not model', async () => {
    const { io, state, replica, me } = await loaded();
    const r = await saveSnapshot(io, state, replica, me, { ...WHOLE, snapshotRootKeys: ['payeeLocations'] });
    expect(r.outcome).toEqual({ skipped: expect.stringContaining('payeeLocations') });
    expect(r.device).toBe(me);
    untouched(io);
  });

  it('writes nothing for a budget below the current data version, which desktop migrates itself', async () => {
    const { io, state, replica, me } = await loaded();
    for (const snapshotDataVersion of ['4.1', null]) {
      expect((await saveSnapshot(io, state, replica, me, { ...WHOLE, snapshotDataVersion })).outcome).toEqual({
        skipped: expect.stringContaining('data version'),
      });
    }
    // "4.2.0" is 4.2 (system.Version).
    expect(
      (await saveSnapshot(new Memory(), state, replica, me, { ...WHOLE, snapshotDataVersion: '4.2.0' })).outcome,
    ).toBe('written');
    untouched(io);
  });

  it('writes nothing when an entity is newer than the knowledge the file would claim', async () => {
    const { io, state, replica, me } = await loaded();
    const one = [...replica.entities.values()].find((e) => e.entityType === 'transaction');
    if (!one) throw new Error('the sample budget has a transaction');
    replica.entities.set(one.entityId, { ...one, entityVersion: 'A-999999' });
    expect((await saveSnapshot(io, state, replica, me, WHOLE)).outcome).toEqual({
      skipped: expect.stringContaining('A-999999'),
    });
    untouched(io);
  });

  it('the load says whether the full file it started from is written back as it was', async () => {
    expect((await loaded()).report.snapshotRewrite).toEqual([]);
    const io = loadFixture();
    const full = `${DESKTOP}/Budget.yfull`;
    // A field desktop never writes when null: written again, it is gone.
    const root = JSON.parse(io.files.get(full) ?? '{}');
    const payee = root.payees[0];
    root.payees[0] = { ...payee, memo: null };
    io.files.set(full, JSON.stringify(root));
    expect((await loaded(io)).report.snapshotRewrite).toEqual([payee.entityId]);
    // Not asked: not checked.
    const state = await readFolder(io, BUDGET);
    expect((await loadReplica(io, state, { device: 'Z', mode: 'resilient' })).report.snapshotRewrite).toBeNull();
  });

  it('a budget loaded from desktop’s full file and diffs after it gets a full file: the check is of the file, not of the diffs', async () => {
    const io = loadFixture();
    const other = await exchange(io, BUDGET, fresh(), shop, () => 0);
    expect(other.published).not.toBeNull();
    const r = await exchange(
      io,
      BUDGET,
      { ...fresh(), newDeviceGUID: 'CCCCCCCC-0000-4000-8000-000000000002' },
      () => undefined,
      () => 0,
      { snapshot: true },
    );
    expect(r.snapshot).toBe('written');
    const { report } = await loadReplica(io, await readFolder(io, BUDGET), {
      device: 'Z',
      mode: 'resilient',
      checkRewrite: true,
      snapshot: undefined,
    });
    expect(report.snapshotRewrite).toEqual([]);
  });

  it('writes nothing for a budget whose own full file this code would not write back as it was, or that was not checked', async () => {
    const { io, state, replica, me } = await loaded();
    expect((await saveSnapshot(io, state, replica, me, { ...WHOLE, snapshotRewrite: ['P-9'] })).outcome).toEqual({
      skipped: expect.stringContaining('P-9'),
    });
    expect((await saveSnapshot(io, state, replica, me, { ...WHOLE, snapshotRewrite: null })).outcome).toEqual({
      skipped: expect.stringContaining('not checked'),
    });
    untouched(io);
  });

  it('writes nothing when concurrent changes were merged since the budget’s full file', async () => {
    const { io, state, replica, me } = await loaded();
    const conflict = { entityId: 'T', local: 'A-1', incoming: 'B-1', kept: true, rule: 'device-order' as const };
    const source = {
      ...WHOLE,
      import: { imported: 2, created: [], overwritten: [], conflicts: [conflict], aggregateArrays: [] },
    };
    expect((await saveSnapshot(io, state, replica, me, source)).outcome).toEqual({
      skipped: expect.stringContaining('concurrent'),
    });
    untouched(io);
  });

  it('writes nothing that would not read back as the budget: an entity a full file has no place for', async () => {
    const { io, state, replica, me } = await loaded();
    replica.entities.set('X-1', { entityId: 'X-1', entityType: 'somethingNew', entityVersion: 'A-1' });
    expect((await saveSnapshot(io, state, replica, me, WHOLE)).outcome).toEqual({
      skipped: expect.stringContaining('X-1'),
    });
    untouched(io);
  });

  it('writes nothing that would not read back as the budget: a category whose master category is missing', async () => {
    const { io, state, replica, me } = await loaded();
    replica.entities.set('S-1', {
      entityId: 'S-1',
      entityType: 'category',
      entityVersion: 'A-1',
      masterCategoryId: 'nowhere',
      name: 'Lost',
    });
    expect((await saveSnapshot(io, state, replica, me, WHOLE)).outcome).toEqual({
      skipped: expect.stringContaining('S-1'),
    });
    untouched(io);
  });

  it('writes nothing once another browser has taken this device', async () => {
    const { io, state, replica, me } = await loaded();
    expect((await saveSnapshot(io, state, replica, me, WHOLE, async () => false)).outcome).toEqual({
      skipped: expect.stringContaining('another browser'),
    });
    untouched(io);
    expect((await saveSnapshot(io, state, replica, me, WHOLE, async () => true)).outcome).toBe('written');
  });

  it('names the full file only once it reads back as written', async () => {
    const { io, state, replica, me } = await loaded();
    const read = io.read.bind(io);
    io.read = async (path) => (await read(path)) + (path.endsWith('/G/Budget.yfull') ? ' ' : '');
    const r = await saveSnapshot(io, state, replica, me, WHOLE);
    expect(r.outcome).toEqual({ failed: expect.stringContaining('read back') });
    expect(r.device).toBe(me);
    expect(io.files.has(`${DATA}/devices/Z.ydevice`)).toBe(false);
  });

  it('a full file the storage refuses costs the exchange nothing: the diff is published and no full file is named', async () => {
    const io = loadFixture();
    const write = io.write.bind(io);
    io.write = async (path, content) => {
      if (path.endsWith('/Budget.yfull')) throw new Error('no space');
      await write(path, content);
    };
    const r = await exchange(io, BUDGET, fresh(), shop, () => 0, { snapshot: true });
    expect(r.published).not.toBeNull();
    expect(r.snapshot).toEqual({ failed: expect.stringContaining('no space') });
    expect(r.device.fullFile).toBeNull();
    expect(io.files.has(`${DATA}/${r.device.deviceGUID}/${r.published}`)).toBe(true);
    const deviceFile = JSON.parse(io.files.get(`${DATA}/devices/${r.device.shortDeviceId}.ydevice`) ?? '{}');
    expect(deviceFile).toMatchObject({
      hasFullKnowledge: false,
      knowledgeInFullBudgetFile: null,
      knowledge: r.knowledge,
    });
  });
});

describe('what desktop loads once Dollar Duty’s full file is in the folder', () => {
  const add = (id: string) => (rep: { write(id: string, e: Partial<Entity>): unknown }) =>
    void rep.write(id, { entityType: 'payee', name: id });
  /** Desktop's load of the folder: which device's full file it started from, and the budget as a full file. */
  async function desktop(io: MemoryIO) {
    const { replica, report } = await loadReplica(io, await readFolder(io, BUDGET), { device: 'Z', mode: 'desktop' });
    return {
      from: report.snapshotDevice,
      imported: report.diffsImported,
      knowledge: formatVV(replica.knowledge),
      file: serializeFull(replica.entities, formatVV(replica.knowledge), {}, replica.childless),
    };
  }
  /** The sample budget after two syncs of a Dollar Duty device with full files on: `first` and `second` are its file each time. */
  async function twoSyncs() {
    const io = loadFixture();
    const a = await exchange(io, BUDGET, fresh(), add('P-1'), () => 0, { snapshot: true });
    const me = { ...fresh(), deviceGUID: a.device.deviceGUID };
    const path = `${DATA}/${a.device.deviceGUID}/Budget.yfull`;
    const first = io.files.get(path) ?? '';
    const before = await desktop(io);
    const b = await exchange(io, BUDGET, me, add('P-2'), () => 0, { snapshot: true });
    expect([a.snapshot, b.snapshot]).toEqual(['written', 'written']);
    return { io, me, letter: a.device.shortDeviceId, path, first, before, a, b };
  }

  it('is the same budget from Dollar Duty’s file alone, with no diff left to take in', async () => {
    const { io, letter, b } = await twoSyncs();
    const whole = await desktop(io);
    expect(whole).toMatchObject({ from: letter, imported: 0, knowledge: b.knowledge });
    // Without desktop's own full file, and then without a single diff: the file holds everything it says it does.
    io.files.delete(`${DESKTOP}/Budget.yfull`);
    expect(await desktop(io)).toEqual(whole);
    for (const p of [...io.files.keys()]) if (p.endsWith('.ydiff')) io.files.delete(p);
    expect(await desktop(io)).toEqual(whole);
  });

  it('with clean-up, deletes old diffs once its file is there, and desktop loads the same budget without them', async () => {
    const minDiffs = CLEANUP.minDiffs;
    CLEANUP.minDiffs = 1;
    try {
      const { io, me } = await twoSyncs();
      const now = Date.parse('2026-11-11T00:00:00Z');
      const old = new Date(now - (CLEANUP.oldDiffDays + 1) * 86_400_000).toISOString();
      for (const p of io.files.keys()) if (p.endsWith('.ydiff')) io.modified.set(p, old);
      const before = await desktop(io);
      const diffs = [...io.files.keys()].filter((p) => p.endsWith('.ydiff'));
      // Asked without a full file, it cleans up nothing.
      expect(
        (
          await exchange(
            io,
            BUDGET,
            me,
            () => undefined,
            () => 0,
            { cleanup: { now } },
          )
        ).cleanup,
      ).toBeNull();
      const r = await exchange(
        io,
        BUDGET,
        me,
        () => undefined,
        () => 0,
        { snapshot: true, cleanup: { now } },
      );
      expect(r.snapshot).toBe('same');
      const gone = r.cleanup && 'deleted' in r.cleanup ? r.cleanup.deleted : [];
      expect(gone.length).toBeGreaterThan(0);
      expect(diffs.filter((p) => !io.files.has(p))).toEqual(gone);
      expect(await desktop(io)).toMatchObject({ knowledge: before.knowledge, file: before.file });
    } finally {
      CLEANUP.minDiffs = minDiffs;
    }
  });

  for (const [loss, lose] of [
    ['lost', (io: MemoryIO, path: string) => void io.files.delete(path)],
    ['unreadable', (io: MemoryIO, path: string) => void io.files.set(path, '{"fileMetaData":')],
  ] as const) {
    it(`a full file ${loss} after the clean-up: the next sync puts the archived diffs back, then writes the file anew`, async () => {
      const minDiffs = CLEANUP.minDiffs;
      CLEANUP.minDiffs = 1;
      try {
        const { io, me, path, a } = await twoSyncs();
        const now = Date.parse('2026-11-11T00:00:00Z');
        const old = new Date(now - (CLEANUP.oldDiffDays + 1) * 86_400_000).toISOString();
        for (const p of io.files.keys()) if (p.endsWith('.ydiff')) io.modified.set(p, old);
        // Desktop not seen for 200 days: it holds back none of Dollar Duty's own diffs, which only Dollar Duty's file then holds.
        io.modified.set(
          `${DATA}/devices/A.ydevice`,
          new Date(now - (CLEANUP.recentDeviceDays + 20) * 86_400_000).toISOString(),
        );
        const before = await desktop(io);
        const r = await exchange(
          io,
          BUDGET,
          me,
          () => undefined,
          () => 0,
          { snapshot: true, cleanup: { now } },
        );
        const gone = r.cleanup && 'deleted' in r.cleanup ? r.cleanup.deleted : [];
        expect(gone.length).toBeGreaterThan(0);
        lose(io, path);
        // The danger: desktop starts from an older full file, and the diffs that held the rest are gone.
        expect(
          await desktop(io).then(
            (d) => d.knowledge,
            () => 'fails',
          ),
        ).not.toBe(before.knowledge);
        // With full files off, the sync only puts the diffs back: desktop loads the same budget from the older file.
        const healed = await exchange(
          io,
          BUDGET,
          me,
          () => undefined,
          () => 0,
        );
        expect([...healed.restored].sort()).toEqual([...gone].sort());
        expect(healed.knowledge).toBe(before.knowledge);
        expect(await desktop(io)).toMatchObject({ knowledge: before.knowledge, file: before.file });
        expect(await desktop(io)).not.toMatchObject({ from: a.device.shortDeviceId });
        // With them on, the next sync writes the file again, though its device file names that knowledge already.
        const again = await exchange(
          io,
          BUDGET,
          me,
          () => undefined,
          () => 0,
          { snapshot: true },
        );
        expect(again.restored).toEqual([]);
        expect(again.snapshot).toBe('written');
        expect(await desktop(io)).toMatchObject({
          from: a.device.shortDeviceId,
          knowledge: before.knowledge,
          file: before.file,
        });
      } finally {
        CLEANUP.minDiffs = minDiffs;
      }
    });
  }

  it('claims no more than it holds: started from desktop’s own file and every diff, the budget is the same', async () => {
    const { io, path, b } = await twoSyncs();
    const ours = await desktop(io);
    io.files.delete(path);
    const theirs = await desktop(io);
    expect(theirs.from).toBe('A');
    expect(theirs.imported).toBeGreaterThan(0);
    expect(compareFullFiles(ours.file, theirs.file)).toEqual([]);
    expect(theirs.knowledge).toBe(b.knowledge);
  });

  it('a sync cut off after the full file and before the device file: desktop loads the same budget, and the next sync names the file', async () => {
    const io = loadFixture();
    const a = await exchange(io, BUDGET, fresh(), add('P-1'), () => 0);
    const me = { ...fresh(), deviceGUID: a.device.deviceGUID };
    const deviceFile = `${DATA}/devices/${a.device.shortDeviceId}.ydevice`;
    const write = io.write.bind(io);
    let cut = false;
    io.write = async (p, c) => {
      // The device file after the full file: the one that names it.
      if (p === deviceFile && io.files.has(`${DATA}/${a.device.deviceGUID}/Budget.yfull`)) {
        cut = true;
        throw new Error('cut off');
      }
      await write(p, c);
    };
    const b = await exchange(io, BUDGET, me, add('P-2'), () => 0, { snapshot: true });
    expect(cut).toBe(true);
    expect(b.snapshot).toEqual({ failed: expect.stringContaining('cut off') });
    expect(JSON.parse(io.files.get(deviceFile) ?? '{}')).toMatchObject({
      hasFullKnowledge: false,
      knowledge: b.knowledge,
    });
    // The file is there, unnamed: desktop starts from its own and takes in both diffs.
    expect(await desktop(io)).toMatchObject({ from: 'A', knowledge: b.knowledge });
    io.write = write;
    const c = await exchange(
      io,
      BUDGET,
      me,
      () => undefined,
      () => 0,
      { snapshot: true },
    );
    expect(c.snapshot).toBe('written');
    const named = await desktop(io);
    expect(named).toMatchObject({ from: a.device.shortDeviceId, imported: 0, knowledge: b.knowledge });
  });

  it('a device file that reached the computer before its full file: desktop goes by what the older file says it holds', async () => {
    const { io, letter, path, first, b } = await twoSyncs();
    const whole = await desktop(io);
    // The device file names the second full file; the folder still has the first.
    io.files.set(path, first);
    const stale = await desktop(io);
    expect(stale).toMatchObject({ from: letter, imported: 1, knowledge: b.knowledge });
    expect(compareFullFiles(stale.file, whole.file)).toEqual([]);
  });

  it('a device file naming a full file that is not there: desktop starts from the next one', async () => {
    const { io, path, b } = await twoSyncs();
    const whole = await desktop(io);
    io.files.delete(path);
    const without = await desktop(io);
    expect(without).toMatchObject({ from: 'A', knowledge: b.knowledge });
    expect(compareFullFiles(without.file, whole.file)).toEqual([]);
  });

  it('a browser whose device another took back writes no full file', async () => {
    const io = loadFixture();
    const old = await exchange(
      io,
      BUDGET,
      { ...fresh(), ask: false },
      () => undefined,
      () => 0,
    );
    await adoptDevice(io, BUDGET, old.device.deviceGUID, { friendlyName: 'New iPhone' }, () => 0);
    const before = io.snapshot();
    await expect(
      exchange(io, BUDGET, { ...fresh(), deviceGUID: old.device.deviceGUID }, add('P-OLD'), () => 0, {
        snapshot: true,
      }),
    ).rejects.toBeInstanceOf(ReplacedError);
    expect(io.snapshot()).toEqual(before);
  });

  it('turned off again, the last full file stays right: desktop starts from it and takes in what came after', async () => {
    const { io, me, letter } = await twoSyncs();
    const c = await exchange(io, BUDGET, me, add('P-3'), () => 0);
    expect(c.snapshot).toBeNull();
    expect(c.device.fullFile).not.toBe(c.knowledge);
    expect(await desktop(io)).toMatchObject({ from: letter, imported: 1, knowledge: c.knowledge });
  });
});

describe('cleaning up old diffs', () => {
  const NOW = Date.parse('2026-11-11T00:00:00Z');
  const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
  /**
   * A folder with `n` diffs of device A, A-0_A-1 … , A's and B's device files, and B at `bKnows`. A's device file names
   * A's full file at `aFull` (there in the folder), B's at `bFull`.
   */
  function folder(n: number, bKnows: string, o: { bModified?: string; aFull?: string; bFull?: string } = {}) {
    const io = new Memory();
    io.files.set(`${ROOT}/Budget.ymeta`, JSON.stringify({ formatVersion: '1.2', relativeDataFolderName: 'data1~X' }));
    const dev = (letter: string, guid: string, knowledge: string, full: string) =>
      JSON.stringify({
        formatVersion: '1.2',
        deviceGUID: guid,
        shortDeviceId: letter,
        friendlyName: letter,
        YNABVersion: 'YNAB 4',
        deviceType: 'Desktop (AIR), OS X',
        hasFullKnowledge: true,
        knowledge,
        knowledgeInFullBudgetFile: full,
        lastDataVersionFullyKnown: '4.2',
        highestDataVersionImported: '4.2',
      });
    io.files.set(`${ROOT}/data1~X/devices/A.ydevice`, dev('A', 'GA', `A-${n}`, o.aFull ?? `A-${n}`));
    io.files.set(`${ROOT}/data1~X/devices/B.ydevice`, dev('B', 'GB', bKnows, o.bFull ?? bKnows));
    io.files.set(`${ROOT}/data1~X/GA/Budget.yfull`, serializeFull(new Map(), o.aFull ?? `A-${n}`));
    if (o.bFull) io.files.set(`${ROOT}/data1~X/GB/Budget.yfull`, serializeFull(new Map(), o.bFull));
    io.modified.set(`${ROOT}/data1~X/devices/A.ydevice`, daysAgo(0));
    io.modified.set(`${ROOT}/data1~X/devices/B.ydevice`, o.bModified ?? daysAgo(1));
    for (let i = 1; i <= n; i++) {
      const path = `${ROOT}/data1~X/GA/A-${i - 1}_A-${i}.ydiff`;
      io.files.set(path, `{"diff":${i}}`);
      // The first half is old, the rest new.
      io.modified.set(path, daysAgo(i <= n / 2 ? 100 : 10));
    }
    return io;
  }
  const me = (fullFile: string | null): Device => ({
    deviceGUID: 'GA',
    shortDeviceId: 'A',
    friendlyName: 'A',
    fullFile,
  });
  const deleted = (o: Awaited<ReturnType<typeof cleanUpDiffs>>) => ('deleted' in o ? o.deleted : o);

  it('deletes nothing below 500 diffs', async () => {
    const io = folder(CLEANUP.minDiffs - 1, 'A-1000', { aFull: 'A-1000' });
    expect(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-1000'), 'A-1000', NOW, 'same')).toEqual({
      deleted: [],
      archive: null,
      purged: [],
    });
  });

  it('deletes only the old diffs every recent device and this device’s full file already have', async () => {
    const io = folder(600, 'A-200', { aFull: 'A-150' });
    const state = await readFolder(io, ROOT);
    const gone = deleted(await cleanUpDiffs(io, state, me('A-150'), 'A-600', NOW, 'same'));
    // Old: 1…300. B knows up to 200; the full file covers up to 150.
    expect(gone).toHaveLength(150);
    expect((gone as string[]).every((p) => Number(/_A-(\d+)\.ydiff$/.exec(p)?.[1]) <= 150)).toBe(true);
    expect(files(io, `${ROOT}/data1~X/GA/`).filter((p) => p.endsWith('.ydiff'))).toHaveLength(450);
  });

  it('lets a device not seen for 180 days hold nothing back, taking at most 200 a run', async () => {
    // 400 old of 800: 200 a run, then fewer than 500 are left and desktop's threshold stops it.
    const io = folder(800, 'A-0', { aFull: 'A-800', bModified: daysAgo(200) });
    const run = async () =>
      deleted(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-800'), 'A-800', NOW, 'same'));
    expect(await run()).toHaveLength(CLEANUP.perRun);
    expect(await run()).toHaveLength(CLEANUP.perRun);
    expect(await run()).toHaveLength(0);
    expect(await listArchives(io, `${ROOT}/data1~X`, 'GA')).toHaveLength(2);
  });

  it('archives every diff it deletes, byte for byte, before deleting one', async () => {
    const io = folder(600, 'A-200', { aFull: 'A-150' });
    const texts = new Map([...io.files].filter(([p]) => p.endsWith('.ydiff')));
    const out = await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-150'), 'A-600', NOW, 'same');
    if (!('deleted' in out) || !out.archive) throw new Error(`no archive: ${JSON.stringify(out)}`);
    expect(out.archive).toBe(`${ROOT}/data1~X/GA/OldDiffs_2026-11-11T00-00-00_A-150.zip`);
    const inside = await readZip(await io.readBytes(out.archive));
    expect(new Map(inside.map((e) => [`${ROOT}/data1~X/${e.name}`, new TextDecoder().decode(e.data)]))).toEqual(
      new Map(out.deleted.map((p) => [p, texts.get(p)])),
    );
  });

  for (const [how, spoil] of [
    ['cut short', async (bytes: Uint8Array) => bytes.slice(0, -1)],
    [
      'with one diff changed',
      async (bytes: Uint8Array) =>
        writeZip((await readZip(bytes)).map((e, i) => (i ? e : { ...e, data: new TextEncoder().encode('{}') }))),
    ],
  ] as const) {
    it(`deletes nothing when the archive reads back ${how}`, async () => {
      const io = folder(600, 'A-200', { aFull: 'A-150' });
      const readBytes = io.readBytes.bind(io);
      io.readBytes = async (path) => (path.endsWith('.zip') ? spoil(await readBytes(path)) : readBytes(path));
      const diffs = [...io.files.keys()].filter((p) => p.endsWith('.ydiff'));
      await expect(cleanUpDiffs(io, await readFolder(io, ROOT), me('A-150'), 'A-600', NOW, 'same')).rejects.toThrow();
      expect(diffs.every((p) => io.files.has(p))).toBe(true);
    });
  }

  it('deletes nothing when this device’s full file does not read as the knowledge its device file names', async () => {
    const io = folder(600, 'A-600');
    io.files.set(`${ROOT}/data1~X/GA/Budget.yfull`, serializeFull(new Map(), 'A-599'));
    expect(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW, 'same')).toEqual({
      skipped: 'this device’s full file does not read as the knowledge its device file names',
    });
    io.files.set(`${ROOT}/data1~X/GA/Budget.yfull`, '{"fileMetaData":');
    expect(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW, 'same')).toHaveProperty(
      'skipped',
    );
    expect([...io.files.keys()].filter((p) => p.endsWith('.ydiff'))).toHaveLength(600);
  });

  it('lets an old archive go only once another device’s full file covers it too, and never the newest', async () => {
    const io = folder(800, 'A-0', { aFull: 'A-600', bModified: daysAgo(200) });
    await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW, 'same');
    await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW + 1000, 'same');
    const [first, second] = await listArchives(io, `${ROOT}/data1~X`, 'GA');
    // B's device file names a full file covering both, but it is not in the folder: nothing goes.
    const bFile = `${ROOT}/data1~X/devices/B.ydevice`;
    io.files.set(bFile, JSON.stringify({ ...JSON.parse(io.files.get(bFile)!), knowledgeInFullBudgetFile: 'A-600' }));
    expect(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW + 2000, 'same')).toMatchObject({
      purged: [],
    });
    // There and reading as that knowledge: the older archive goes, the newest stays.
    io.files.set(`${ROOT}/data1~X/GB/Budget.yfull`, serializeFull(new Map(), 'A-600'));
    expect(await cleanUpDiffs(io, await readFolder(io, ROOT), me('A-600'), 'A-600', NOW + 3000, 'same')).toMatchObject({
      purged: [first.path],
    });
    expect((await listArchives(io, `${ROOT}/data1~X`, 'GA')).map((a) => a.path)).toEqual([second.path]);
  });

  it('deletes nothing without a full file of its own, nor a diff with no time', async () => {
    const io = folder(600, 'A-600');
    const state = await readFolder(io, ROOT);
    expect(await cleanUpDiffs(io, state, me(null), 'A-600', NOW, 'same')).toHaveProperty('skipped');
    const diffs = await (await import('../../src/engine/sync/folder-state')).listDiffs(io, state);
    expect(diffsToDelete(state, diffs, new Map(), me('A-600'), 'A-600', NOW)).toEqual([]);
  });

  it('keeps what a full file desktop would load before this device’s still needs', async () => {
    // This device is B, with 600 diffs of its own. A's full file is concurrent with B's: it knows one more of A's
    // changes, so desktop ranks it first and loads it, then replays B's diffs from B-100 on.
    const io = new Memory();
    io.files.set(`${ROOT}/Budget.ymeta`, JSON.stringify({ formatVersion: '1.2', relativeDataFolderName: 'data1~X' }));
    const dev = (letter: string, guid: string, knowledge: string, full: string) =>
      JSON.stringify({
        formatVersion: '1.2',
        deviceGUID: guid,
        shortDeviceId: letter,
        friendlyName: letter,
        YNABVersion: 'YNAB 4',
        deviceType: 'Desktop (AIR), OS X',
        hasFullKnowledge: true,
        knowledge,
        knowledgeInFullBudgetFile: full,
        lastDataVersionFullyKnown: '4.2',
        highestDataVersionImported: '4.2',
      });
    io.files.set(`${ROOT}/data1~X/devices/A.ydevice`, dev('A', 'GA', 'A-301,B-600', 'A-301,B-100'));
    io.files.set(`${ROOT}/data1~X/devices/B.ydevice`, dev('B', 'GB', 'A-300,B-600', 'A-300,B-600'));
    io.files.set(`${ROOT}/data1~X/GB/Budget.yfull`, serializeFull(new Map(), 'A-300,B-600'));
    for (const f of ['A', 'B']) io.modified.set(`${ROOT}/data1~X/devices/${f}.ydevice`, daysAgo(0));
    for (let i = 1; i <= 600; i++) {
      const path = `${ROOT}/data1~X/GB/B-${i - 1}_B-${i}.ydiff`;
      io.files.set(path, `{"diff":${i}}`);
      io.modified.set(path, daysAgo(i <= 300 ? 100 : 10));
    }
    const state = await readFolder(io, ROOT);
    expect(snapshotCandidates(state.devices.map((d) => d.device)).map((d) => d.shortDeviceId)).toEqual(['A', 'B']);
    const meB: Device = { deviceGUID: 'GB', shortDeviceId: 'B', friendlyName: 'B', fullFile: 'A-300,B-600' };
    const gone = deleted(await cleanUpDiffs(io, state, meB, 'A-301,B-600', NOW, 'same'));
    expect(gone).toHaveLength(100);
    expect((gone as string[]).every((p) => Number(/_B-(\d+)\.ydiff$/.exec(p)?.[1]) <= 100)).toBe(true);
  });

  it('deletes nothing unless this sync found the full file already there', async () => {
    const io = folder(600, 'A-600');
    const state = await readFolder(io, ROOT);
    const before = io.snapshot();
    // Just written: it waits for a sync the file has outlived.
    expect(await cleanUpDiffs(io, state, me('A-600'), 'A-600', NOW, 'written')).toHaveProperty('skipped');
    expect(await cleanUpDiffs(io, state, me('A-600'), 'A-600', NOW, { skipped: 'x' })).toHaveProperty('skipped');
    expect(await cleanUpDiffs(io, state, me('A-600'), 'A-600', NOW, { failed: 'x' })).toHaveProperty('skipped');
    expect(io.snapshot()).toEqual(before);
  });

  it('deletes nothing when the device file no longer names this device’s full file', async () => {
    // The sync read the folder; since then another browser or desktop changed what A's device file names.
    const io = folder(600, 'A-600');
    const state = await readFolder(io, ROOT);
    const path = `${ROOT}/data1~X/devices/A.ydevice`;
    io.files.set(path, JSON.stringify({ ...JSON.parse(io.files.get(path)!), knowledgeInFullBudgetFile: 'A-500' }));
    const before = io.snapshot();
    expect(await cleanUpDiffs(io, state, me('A-600'), 'A-600', NOW, 'same')).toEqual({
      skipped: 'the device file does not name this device’s full file',
    });
    expect(io.snapshot()).toEqual(before);
  });

  it('deletes nothing when this device’s full file is not in the folder', async () => {
    const io = folder(600, 'A-600');
    const state = await readFolder(io, ROOT);
    io.files.delete(`${ROOT}/data1~X/GA/Budget.yfull`);
    const before = io.snapshot();
    expect(await cleanUpDiffs(io, state, me('A-600'), 'A-600', NOW, 'same')).toEqual({
      skipped: 'this device’s full file is not in the folder',
    });
    expect(io.snapshot()).toEqual(before);
  });
});
