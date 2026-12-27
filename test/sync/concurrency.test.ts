// The load asks Dropbox for several files at once (src/engine/sync/load.ts), and takes in what they hold as before.

import { describe, expect, it } from 'vitest';
import { openFolder, type SyncIO } from '../../src/engine/sync';

/** The limit in src/engine/sync/load.ts (DIFF_READ_CONCURRENCY). */
const DIFF_READ_CONCURRENCY = 8;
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
const full = (k: string) =>
  JSON.stringify({
    fileMetaData: { currentKnowledge: k, budgetDataVersion: '4.2', entityType: 'fileMetaData' },
    transactions: [],
  });
const diff = (n: number) => ({
  name: `A-${n}_A-${n + 1}.ydiff`,
  text: JSON.stringify({
    formatVersion: null,
    dataVersion: '4.2',
    shortDeviceId: 'A',
    deviceGUID: 'GA',
    budgetDataGUID: null,
    startVersion: `A-${n}`,
    endVersion: `A-${n + 1}`,
    publishTime: 'Fri Oct 16 09:00:00 GMT+0530 2026',
    items: [{ entityId: `t${n}`, entityType: 'transaction', entityVersion: `A-${n + 1}`, amount: -n }],
  }),
});

/** A folder of one desktop device with `count` chained diffs, behind an IO that answers after a pause and keeps a log. */
function slowBudget(count: number, extra: Record<string, string> = {}) {
  const files: Record<string, string> = {
    [`${B}/Budget.ymeta`]: JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~X' }),
    [`${D}/devices/A.ydevice`]: device('A', 'GA', 'A-1', `A-${count + 1}`),
    [`${D}/devices/C.ydevice`]: device('C', 'GC', null, 'A-1'),
    [`${D}/devices/D.ydevice`]: device('D', 'GD', null, 'A-1'),
    [`${D}/GA/Budget.yfull`]: full('A-1'),
    ...extra,
  };
  const names: string[] = [];
  for (let n = 1; n <= count; n++) {
    const d = diff(n);
    names.push(d.name);
    files[`${D}/GA/${d.name}`] = d.text;
  }
  const log: string[] = [];
  const peak = { now: 0, max: 0, started: [] as string[] };
  const pause = () => new Promise((r) => setTimeout(r, 5));
  const track = async <T>(what: string, body: () => T): Promise<T> => {
    peak.started.push(what);
    peak.now++;
    peak.max = Math.max(peak.max, peak.now);
    try {
      await pause();
      return body();
    } finally {
      peak.now--;
    }
  };
  const io: SyncIO = {
    list: (p) =>
      track(`list ${p}`, () => {
        const prefix = `${p}/`;
        return [
          ...new Set(
            Object.keys(files)
              .filter((f) => f.startsWith(prefix))
              .map((f) => f.slice(prefix.length).split('/')[0]),
          ),
        ];
      }),
    read: (p) =>
      track(`read ${p}`, () => {
        log.push(p);
        if (!(p in files)) throw new Error(`ENOENT ${p}`);
        return files[p];
      }),
    write: async () => {},
    create: async () => {},
  };
  return { io, files, names, peak, log };
}

describe('concurrent reads', () => {
  it('reads diffs together, up to the limit, and imports them all', async () => {
    const { io, peak, names } = slowBudget(40);
    const opened = await openFolder(io, B, { as: 'desktop' });
    expect(opened.diffsImported).toBe(40);
    expect(opened.knowledge.toString()).toBe('A-41');
    expect(opened.entities.size).toBe(40);
    const diffPeak = peak.max;
    expect(diffPeak).toBeGreaterThan(1);
    expect(diffPeak).toBeLessThanOrEqual(DIFF_READ_CONCURRENCY + 1); // + the snapshot downloading next to them
    expect(peak.started.filter((s) => s.endsWith('.ydiff')).length).toBe(names.length);
  });

  it('reads device files and lists device folders together', async () => {
    const { io, peak } = slowBudget(0);
    await openFolder(io, B, { as: 'phone' });
    const firstReads = peak.started.filter((s) => s.endsWith('.ydevice'));
    expect(firstReads).toHaveLength(3);
    // All three device files were started before the first of them finished: they overlapped.
    expect(peak.started.indexOf(firstReads[2])).toBeLessThan(peak.started.findIndex((s) => s.includes('/GA')));
    expect(peak.max).toBeGreaterThanOrEqual(3);
  });

  it('starts the diffs while the snapshot is still downloading', async () => {
    const { io, peak } = slowBudget(5);
    await openFolder(io, B, { as: 'phone' });
    const yfull = peak.started.findIndex((s) => s.endsWith('Budget.yfull'));
    // All five diff reads were begun within a few requests of the snapshot's, long before it could have finished.
    const diffsStarted = peak.started.map((s, i) => (s.endsWith('.ydiff') ? i : -1)).filter((i) => i >= 0);
    expect(diffsStarted).toHaveLength(5);
    expect(Math.max(...diffsStarted)).toBeLessThan(yfull + 6);
  });

  it("'resilient': drops the first unreadable diff in plan order and plans again without it", async () => {
    const { io, files, names } = slowBudget(12);
    files[`${D}/GA/${names[3]}`] = '{ half'; // A-4
    files[`${D}/GA/${names[8]}`] = '{ half'; // A-9, behind the first bad one
    const opened = await openFolder(io, B, { as: 'phone' });
    expect(opened.unreadableDiffs).toEqual([names[3]]);
    expect(opened.diffsImported).toBe(3);
    expect(opened.knowledge.toString()).toBe('A-4');
    expect(opened.cantImport).toEqual(names.slice(4));
  });

  it("'resilient': a bad diff late in the plan does not hide the ones before it", async () => {
    const { io, files, names } = slowBudget(12);
    files[`${D}/GA/${names[10]}`] = 'nope';
    const opened = await openFolder(io, B, { as: 'phone' });
    expect(opened.unreadableDiffs).toEqual([names[10]]);
    expect(opened.diffsImported).toBe(10);
    expect(opened.knowledge.toString()).toBe('A-11');
  });

  it("'desktop': throws on the first unreadable diff in plan order, not the first to fail", async () => {
    const { io, files, names } = slowBudget(12);
    files[`${D}/GA/${names[2]}`] = '{ half';
    files[`${D}/GA/${names[1]}`] = '{ half';
    const opened = await openFolder(io, B, { as: 'desktop' });
    expect(opened.opens).toBe(false);
    expect(opened.why).toContain(`Could not read diff ${names[1]}`);
  });

  it('a diff that is listed but cannot be downloaded is unreadable, not skipped silently, and the load goes on', async () => {
    const { io, names, files } = slowBudget(6);
    const failing: SyncIO = {
      ...io,
      read: (p) => (p.endsWith(names[2]) ? Promise.reject(new Error('503')) : io.read(p)),
    };
    expect(files[`${D}/GA/${names[2]}`]).toBeDefined();
    const opened = await openFolder(failing, B, { as: 'phone' });
    expect(opened.unreadableDiffs).toEqual([names[2]]);
    expect(opened.knowledge.toString()).toBe('A-3');
  });

  it('a snapshot that is listed but fails to download still fails the load', async () => {
    const { io } = slowBudget(3);
    const failing: SyncIO = {
      ...io,
      read: (p) => (p.endsWith('Budget.yfull') ? Promise.reject(new Error('503')) : io.read(p)),
    };
    await expect(openFolder(failing, B, { as: 'phone' })).rejects.toThrow('503');
  });
});
