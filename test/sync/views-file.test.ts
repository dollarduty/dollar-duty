// Custom views live beside the budget, one file per device, never in YNAB 4's own files, merged view by view as targets
// are (entries-file.ts). Targets' files keep the format they had before the two shared a writer.
import { describe, expect, it } from 'vitest';
import { MemoryIO } from '../../src/engine/sync/memory-io';
import { entriesFileName, KINDS, readEntries, writeEntries } from '../../src/engine/sync/entries-file';

const BUDGET = '/YNAB/Home~1A2B3C4D.ynab4';
const PHONE = 'AAAAAAAA-0000-0000-0000-000000000001';
const DESK = 'BBBBBBBB-0000-0000-0000-000000000002';
const folder = () => new MemoryIO(new Map([[`${BUDGET}/Budget.ymeta`, '{}']]));
const bills = { name: 'Bills', groups: [], categories: ['rent'] };

async function viewsOf(io: MemoryIO) {
  const read = await readEntries(io, BUDGET, 'views');
  if (!('entries' in read)) throw new Error(`unreadable: ${JSON.stringify(read)}`);
  return Object.fromEntries(Object.entries(read.entries).map(([id, e]) => [id, e.value]));
}

describe('a budget’s views files', () => {
  it('are written beside Budget.ymeta, apart from the targets files, and leave every other file alone', async () => {
    const io = folder();
    const before = io.snapshot();
    await writeEntries(io, BUDGET, 'views', PHONE, { v1: bills }, '2026-12-11T10:00:00.000Z');
    const added = [...io.files.keys()].filter((k) => !before.has(k));
    expect(added).toEqual([`${BUDGET}/${entriesFileName('views', PHONE)}`]);
    expect(entriesFileName('views', PHONE)).toBe(`dollar-duty.views.${PHONE}.json`);
    const file = JSON.parse(io.files.get(added[0]) ?? '');
    expect(file.version).toBe(KINDS.views.version);
    expect(file.views.v1).toMatchObject({ value: bills, by: PHONE });
    expect(await readEntries(io, BUDGET, 'targets')).toEqual({ entries: {} });
  });

  it('merge view by view across devices, the newest edit winning, a removal kept as null', async () => {
    const io = folder();
    await writeEntries(
      io,
      BUDGET,
      'views',
      PHONE,
      { v1: bills, v2: { ...bills, name: 'Fun' } },
      '2026-12-11T10:00:00.000Z',
    );
    await writeEntries(
      io,
      BUDGET,
      'views',
      DESK,
      { v1: { ...bills, name: 'Bills & rent' } },
      '2026-12-11T09:00:00.000Z',
    );
    await writeEntries(io, BUDGET, 'views', PHONE, { v2: null }, '2026-12-11T08:00:00.000Z');
    // The desk's edit came after the phone's (it had read it), though its clock was behind; so did the phone's removal.
    expect(await viewsOf(io)).toEqual({ v1: { ...bills, name: 'Bills & rent' }, v2: null });
  });

  it('read as a later version’s when one wrote them, and refuse to write over it', async () => {
    const io = folder();
    io.files.set(`${BUDGET}/${entriesFileName('views', DESK)}`, JSON.stringify({ version: 2, views: {} }));
    expect(await readEntries(io, BUDGET, 'views')).toEqual({ unknown: 2 });
    await expect(writeEntries(io, BUDGET, 'views', PHONE, { v1: bills }, '2026-12-11T10:00:00.000Z')).rejects.toThrow(
      /views were saved by a later version/,
    );
  });

  it('leave targets’ files in the format they had: { version: 1, targets }', async () => {
    const io = folder();
    await writeEntries(
      io,
      BUDGET,
      'targets',
      PHONE,
      { food: { type: 'NEED', amount: 100 } },
      '2026-12-11T10:00:00.000Z',
    );
    const file = JSON.parse(io.files.get(`${BUDGET}/${entriesFileName('targets', PHONE)}`) ?? '');
    expect(Object.keys(file)).toEqual(['version', 'targets']);
    expect(file.targets.food).toEqual({
      value: { type: 'NEED', amount: 100 },
      stamp: '2026-12-11T10:00:00.000Z',
      by: PHONE,
    });
    expect(await readEntries(io, BUDGET, 'views')).toEqual({ entries: {} });
  });
});
