// Targets live beside the budget, one file per device, never in YNAB 4's own files: each device writes only its own
// file, holding every target it knows, and a reader merges them category by category, the newest stamp winning.
import { describe, expect, it } from 'vitest';
import { MemoryIO } from '../../src/engine/sync/memory-io';
import { entriesFileName, KINDS, readEntries, writeEntries } from '../../src/engine/sync/entries-file';

const BUDGET = '/YNAB/Home~1A2B3C4D.ynab4';
const PHONE = 'AAAAAAAA-0000-0000-0000-000000000001';
const DESK = 'BBBBBBBB-0000-0000-0000-000000000002';
const folder = () => new MemoryIO(new Map([[`${BUDGET}/Budget.ymeta`, '{}']]));
const need = (amount: number) => ({ type: 'NEED', amount });

async function targetsOf(io: MemoryIO) {
  const read = await readEntries(io, BUDGET, 'targets');
  if (!('entries' in read)) throw new Error(`unreadable: ${JSON.stringify(read)}`);
  return Object.fromEntries(Object.entries(read.entries).map(([id, e]) => [id, e.value]));
}

describe('a budget’s targets files', () => {
  it('are none when the budget has no file', async () => {
    expect(await readEntries(folder(), BUDGET, 'targets')).toEqual({ entries: {} });
  });

  it('are written at the budget folder’s top level, which YNAB4 never reads, and leave its files alone', async () => {
    const io = folder();
    const before = io.snapshot();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T10:00:00.000Z');
    const added = [...io.files.keys()].filter((k) => !before.has(k));
    expect(added).toEqual([`${BUDGET}/${entriesFileName('targets', PHONE)}`]);
    expect(JSON.parse(io.files.get(added[0]) ?? '').version).toBe(KINDS.targets.version);
    for (const [k, v] of before) expect(io.files.get(k)).toBe(v);
    expect(await targetsOf(io)).toEqual({ food: need(100) });
  });

  it('keep both devices’ edits to different categories', async () => {
    const io = folder();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T10:00:00.000Z');
    await writeEntries(io, BUDGET, 'targets', DESK, { rent: need(900) }, '2026-11-22T10:00:00.000Z');
    expect(await targetsOf(io)).toEqual({ food: need(100), rent: need(900) });
  });

  it('give the same category the newer edit, whichever device made it', async () => {
    const io = folder();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T10:00:00.000Z');
    await writeEntries(io, BUDGET, 'targets', DESK, { food: need(250) }, '2026-11-22T11:00:00.000Z');
    expect(await targetsOf(io)).toEqual({ food: need(250) });
  });

  it('let a later edit win even when its device’s clock is behind', async () => {
    const io = folder();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T12:00:00.000Z');
    // The desk's clock reads an hour earlier, but it saw the phone's edit before making its own.
    await writeEntries(io, BUDGET, 'targets', DESK, { food: need(250) }, '2026-11-22T11:00:00.000Z');
    expect(await targetsOf(io)).toEqual({ food: need(250) });
  });

  it('carry a removal to every device', async () => {
    const io = folder();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T10:00:00.000Z');
    await writeEntries(io, BUDGET, 'targets', DESK, { food: null }, '2026-11-22T11:00:00.000Z');
    expect(await targetsOf(io)).toEqual({ food: null });
  });

  it('keep every target when one device’s file is lost, as each holds all it knew', async () => {
    const io = folder();
    await writeEntries(io, BUDGET, 'targets', PHONE, { food: need(100) }, '2026-11-22T10:00:00.000Z');
    await writeEntries(io, BUDGET, 'targets', DESK, { rent: need(900) }, '2026-11-22T11:00:00.000Z');
    io.files.delete(`${BUDGET}/${entriesFileName('targets', PHONE)}`);
    expect(await targetsOf(io)).toEqual({ food: need(100), rent: need(900) });
  });

  it('refuse a file a later version wrote, and say so', async () => {
    const io = folder();
    io.files.set(
      `${BUDGET}/${entriesFileName('targets', DESK)}`,
      JSON.stringify({ version: KINDS.targets.version + 1, targets: {} }),
    );
    expect(await readEntries(io, BUDGET, 'targets')).toEqual({ unknown: KINDS.targets.version + 1 });
    await expect(
      writeEntries(io, BUDGET, 'targets', PHONE, { food: need(1) }, '2026-11-22T10:00:00.000Z'),
    ).rejects.toThrow();
  });

  it('refuse a file that isn’t JSON, and leave it as it is', async () => {
    const io = folder();
    const path = `${BUDGET}/${entriesFileName('targets', DESK)}`;
    io.files.set(path, 'not json');
    await expect(readEntries(io, BUDGET, 'targets')).rejects.toThrow('isn’t JSON');
    await expect(
      writeEntries(io, BUDGET, 'targets', PHONE, { food: need(1) }, '2026-11-22T10:00:00.000Z'),
    ).rejects.toThrow('isn’t JSON');
    expect(io.files.get(path)).toBe('not json');
  });
});
