// YNAB 4 never notices a budget's targets: with every device's targets file beside the budget, the folder reads the same
// to the sync (the devices, their diffs and the data folder it follows), so desktop opens and syncs it as before.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listDiffs, readFolder } from '../../src/engine/sync/folder-state';
import { MemoryIO } from '../../src/engine/sync/memory-io';
import { entriesFileName, writeEntries } from '../../src/engine/sync/entries-file';

const FIXTURE = join(__dirname, '../fixtures/Two~D293CE43.ynab4');
const BUDGET = '/YNAB/Two~D293CE43.ynab4';

function load(): MemoryIO {
  const files = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(`${BUDGET}/${relative(FIXTURE, p)}`, readFileSync(p, 'latin1'));
    }
  };
  walk(FIXTURE);
  return new MemoryIO(files);
}

describe('a budget’s targets files, seen from YNAB4’s side', () => {
  it('change nothing the sync reads of the folder', async () => {
    const io = load();
    const before = await readFolder(io, BUDGET);
    const diffsBefore = await listDiffs(io, before);
    await writeEntries(
      io,
      BUDGET,
      'targets',
      'AAAAAAAA-0000-0000-0000-000000000001',
      { food: { type: 'NEED', amount: 100 } },
      '2026-11-22T10:00:00.000Z',
    );
    await writeEntries(
      io,
      BUDGET,
      'targets',
      'BBBBBBBB-0000-0000-0000-000000000002',
      { rent: { type: 'TB', amount: 900 } },
      '2026-11-22T11:00:00.000Z',
    );
    expect(io.files.has(`${BUDGET}/${entriesFileName('targets', 'AAAAAAAA-0000-0000-0000-000000000001')}`)).toBe(true);
    const after = await readFolder(io, BUDGET);
    expect(after).toEqual(before);
    expect(await listDiffs(io, after)).toEqual(diffsBefore);
  });
});
