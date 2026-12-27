// Fault injection at the folder level: what Dropbox can do to the files, and what each reader makes of them.
// Files are written here as desktop writes them, by name and JSON, so the sync's own reading is what is tested.

import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { exchange, openFolder, type SyncIO } from '../../src/engine/sync';

function memIO(files: Record<string, string>): SyncIO & { files: Record<string, string> } {
  return {
    files,
    async list(path) {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      return [
        ...new Set(
          Object.keys(files)
            .filter((f) => f.startsWith(prefix))
            .map((f) => f.slice(prefix.length).split('/')[0]),
        ),
      ];
    },
    async read(path) {
      if (!(path in files)) throw new Error(`ENOENT ${path}`);
      return files[path];
    },
    async write(path, content) {
      files[path] = content;
    },
    async create(path, content) {
      if (path in files) throw new Error(`EEXIST ${path}`);
      files[path] = content;
    },
  };
}

const B = '/b.ynab4';
const D = `${B}/data1~X`;
const device = (id: string, guid: string, full: string | null, knowledge: string) =>
  JSON.stringify({
    formatVersion: '1.2',
    deviceGUID: guid,
    shortDeviceId: id,
    hasFullKnowledge: !!full,
    knowledge,
    knowledgeInFullBudgetFile: full,
    lastDataVersionFullyKnown: '4.2',
    highestDataVersionImported: '4.2',
  });
const full = (k: string, txns: object[]) =>
  JSON.stringify({
    fileMetaData: { currentKnowledge: k, budgetDataVersion: '4.2', entityType: 'fileMetaData' },
    transactions: txns,
  });
const txn = (id: string, version: string, amount: number, extra: object = {}) => ({
  entityId: id,
  entityType: 'transaction',
  entityVersion: version,
  amount,
  ...extra,
});
/** A diff as desktop names and writes it: "<start>_<writer's end element>.ydiff". */
const diff = (dev: string, start: string, end: string, items: object[]) => ({
  name: `${start}_${end.split(',').find((e) => e.startsWith(`${dev}-`))}.ydiff`,
  text: JSON.stringify({
    formatVersion: null,
    dataVersion: '4.2',
    shortDeviceId: dev,
    deviceGUID: `G${dev}`,
    budgetDataGUID: null,
    startVersion: start,
    endVersion: end,
    publishTime: 'Fri Oct 16 09:00:00 GMT+0530 2026',
    items,
  }),
});

function budget() {
  const d1 = diff('A', 'A-1', 'A-2', [txn('t1', 'A-2', -10)]);
  const d2 = diff('A', 'A-2', 'A-3', [txn('t2', 'A-3', -20)]);
  const io = memIO({
    [`${B}/Budget.ymeta`]: JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~X' }),
    [`${D}/devices/A.ydevice`]: device('A', 'GA', 'A-1', 'A-3'),
    [`${D}/GA/Budget.yfull`]: full('A-1', [txn('t0', 'A-1', -5)]),
    [`${D}/GA/${d1.name}`]: d1.text,
    [`${D}/GA/${d2.name}`]: d2.text,
  });
  return { io, d1, d2 };
}

describe('reading a folder Dropbox is still filling', () => {
  it('imports a complete chain', async () => {
    const { io } = budget();
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop.diffsImported).toBe(2);
    expect(desktop.knowledge.toString()).toBe('A-3');
  });

  it('a half-written diff: desktop fails to open, Dollar Duty imports what it can and retries later', async () => {
    const { io, d1, d2 } = budget();
    io.files[`${D}/GA/${d1.name}`] = d1.text.slice(0, 40);
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop).toMatchObject({ opens: false, why: expect.stringMatching(/Could not read diff/) });
    const phone = await openFolder(io, B, { as: 'phone' });
    expect(phone.unreadableDiffs).toEqual([d1.name]);
    // d2 depends on d1, so it waits too: nothing is imported out of causal order.
    expect(phone.cantImport).toEqual([d2.name]);
    expect(phone.knowledge.toString()).toBe('A-1');
    io.files[`${D}/GA/${d1.name}`] = d1.text; // the rest of the file arrives
    expect((await openFolder(io, B, { as: 'phone' })).knowledge.toString()).toBe('A-3');
  });

  it('a missing link (file not synced yet, or cleaned up) is a broken chain for desktop', async () => {
    const { io, d1, d2 } = budget();
    delete io.files[`${D}/GA/${d1.name}`];
    expect(await openFolder(io, B, { as: 'desktop' })).toMatchObject({
      opens: false,
      why: expect.stringMatching(/broken diff chain/),
      cantImport: [d2.name],
    });
    expect((await openFolder(io, B, { as: 'phone' })).cantImport).toHaveLength(1);
  });

  it('a duplicate delivery (conflicted copy) is ignored, as desktop ignores it', async () => {
    const { io, d1 } = budget();
    io.files[`${D}/GA/${d1.name.replace('.ydiff', " (Mac's conflicted copy 2026-10-16).ydiff")}`] = d1.text;
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop.diffsImported).toBe(2);
    expect(desktop.knowledge.toString()).toBe('A-3');
  });

  it('an unreadable device file stops desktop from opening the budget at all', async () => {
    const { io } = budget();
    io.files[`${D}/devices/B.ydevice`] = '{"formatVersion":"1.2","deviceGUID":"GB"'; // half-written
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop).toMatchObject({
      opens: false,
      why: expect.stringMatching(/Desktop cannot read device file B.ydevice/),
    });
    expect(desktop.devices.map((d) => d.letter)).toEqual(['A']);
  });

  it('desktop ignores device files with names longer than one letter, and the diffs in their folders', async () => {
    const { io } = budget();
    io.files[`${D}/devices/AA.ydevice`] = device('AA', 'GAA', null, 'A-3,AA-1');
    const d = diff('AA', 'A-3,AA-0', 'A-3,AA-1', [txn('t9', 'AA-1', -1)]);
    io.files[`${D}/GAA/${d.name}`] = d.text;
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop.devices.map((x) => x.letter)).toEqual(['A']);
    expect(desktop.entities.has('t9')).toBe(false);
  });
});

describe('writing', () => {
  it('publishes a diff named and versioned like desktop, then the device file', async () => {
    const { io: store } = budget();
    const io = new ValidatingIO(store, { shapes: null, unverified: 'fail' });
    const first = await exchange(
      io,
      B,
      { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'Phone' },
      (replica) => replica.write('t1', { memo: 'coffee' }),
      Date.now,
    );
    expect(first.device.shortDeviceId).toBe('B');
    expect(first.published).toBe('A-3,B-0_B-1.ydiff');
    expect(Object.keys(store.files).filter((f) => f.startsWith(`${D}/${first.device.deviceGUID}/`))).toEqual([
      `${D}/${first.device.deviceGUID}/A-3,B-0_B-1.ydiff`,
    ]);
    const dev = JSON.parse(store.files[`${D}/devices/B.ydevice`]);
    expect([dev.knowledge, dev.hasFullKnowledge, dev.knowledgeInFullBudgetFile]).toEqual(['A-3,B-1', false, null]);
  });

  it('never overwrites a diff file already there, even one it cannot read', async () => {
    const { io } = budget();
    const me = await exchange(
      io,
      B,
      { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'Phone' },
      () => undefined,
      Date.now,
    );
    // Another writer as B got there first and its file is still arriving.
    const theirs = `${D}/${me.device.deviceGUID}/A-3,B-0_B-1.ydiff`;
    io.files[theirs] = '{"items": [';
    await expect(
      exchange(
        io,
        B,
        { deviceGUID: me.device.deviceGUID, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'Phone' },
        (replica) => replica.write('t1', { memo: 'tea' }),
        Date.now,
      ),
    ).rejects.toThrow(/still syncing/);
    expect(io.files[theirs]).toBe('{"items": [');
  });

  it('takes the first unused letter, and never a two-letter id', async () => {
    const { io } = budget();
    for (const id of 'BCDEFGHIJKLMNOPQRSTUVWXY')
      io.files[`${D}/devices/${id}.ydevice`] = device(id, `G${id}`, null, 'A-3');
    io.files[`${D}/devices/AA.ydevice`] = device('AA', 'GAA', null, 'A-3');
    expect(
      (
        await exchange(
          io,
          B,
          { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'Phone' },
          () => undefined,
          Date.now,
        )
      ).device.shortDeviceId,
    ).toBe('Z');
    await expect(
      exchange(
        io,
        B,
        { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'Another' },
        () => undefined,
        Date.now,
      ),
    ).rejects.toThrow(/already has 26 devices/);
  });
});

describe('desktop parsing quirks', () => {
  it('reads the end counter with a lenient parseInt: anything after the number is ignored', async () => {
    const { io, d2 } = budget();
    delete io.files[`${D}/GA/${d2.name}`];
    io.files[`${D}/GA/A-2_A-3 (1).ydiff`] = d2.text;
    expect((await openFolder(io, B, { as: 'desktop' })).knowledge.toString()).toBe('A-3');
  });

  it("rebuilds the end of a diff from its start: only the writer's own element is in the name", async () => {
    const { io } = budget();
    io.files[`${D}/devices/C.ydevice`] = device('C', 'GC', null, 'A-3,C-1');
    const d = diff('C', 'A-3,C-0', 'A-3,C-1', [txn('t3', 'C-1', -1)]);
    expect(d.name).toBe('A-3,C-0_C-1.ydiff');
    io.files[`${D}/GC/${d.name}`] = d.text;
    const desktop = await openFolder(io, B, { as: 'desktop' });
    expect(desktop.knowledge.toString()).toBe('A-3,C-1');
    expect(desktop.entities.has('t3')).toBe(true);
  });

  it('starts from the snapshot first by the lexicographic compareForSort, not by dominance', async () => {
    // Neither A-1,B-9 nor A-2 dominates the other; desktop takes A-2 (the higher first element).
    const io = memIO({
      [`${B}/Budget.ymeta`]: JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~X' }),
      [`${D}/devices/A.ydevice`]: device('A', 'GA', 'A-2', 'A-2'),
      [`${D}/devices/B.ydevice`]: device('B', 'GB', 'A-1,B-9', 'A-1,B-9'),
      [`${D}/GA/Budget.yfull`]: full('A-2', [txn('t0', 'A-1', -5)]),
      [`${D}/GB/Budget.yfull`]: full('A-1,B-9', [txn('t0', 'A-1', -5)]),
    });
    expect((await openFolder(io, B, { as: 'phone' })).snapshotDevice).toBe('A');
    // And a smaller device id sorts later: of B-1 and A-1, A-1 is first, though B is listed first.
    const listed = memIO({
      [`${B}/Budget.ymeta`]: JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~X' }),
      [`${D}/devices/B.ydevice`]: device('B', 'GB', 'B-1', 'B-1'),
      [`${D}/devices/A.ydevice`]: device('A', 'GA', 'A-1', 'A-1'),
      [`${D}/GB/Budget.yfull`]: full('B-1', [txn('t0', 'B-1', -5)]),
      [`${D}/GA/Budget.yfull`]: full('A-1', [txn('t0', 'A-1', -5)]),
    });
    expect((await openFolder(listed, B, { as: 'phone' })).devices.map((d) => d.letter)).toEqual(['B', 'A']);
    expect((await openFolder(listed, B, { as: 'phone' })).snapshotDevice).toBe('A');
  });
});
