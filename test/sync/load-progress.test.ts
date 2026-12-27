// A load says how far it is (sync/load.ts onProgress), for the first open's screen: the full file, then each diff after
// it. Telling changes nothing of the load, and a listener that throws stops nothing.
import { describe, expect, it } from 'vitest';
import { exchange } from '../../src/engine/sync';
import { readFolder } from '../../src/engine/sync/folder-state';
import { type LoadProgress, loadReplica } from '../../src/engine/sync/load';
import { BUDGET, loadFixture } from '../support/fixture';

/** The sample budget after another device published two diffs over its full file. */
async function withDiffs() {
  const io = loadFixture();
  const phone = { deviceGUID: null, newDeviceGUID: 'BBBBBBBB-0000-4000-8000-000000000001', friendlyName: 'My iPhone' };
  const first = await exchange(
    io,
    BUDGET,
    phone,
    (r) => void r.write('P-1', { entityType: 'payee', name: 'Shop' }),
    () => 0,
  );
  await exchange(
    io,
    BUDGET,
    { ...phone, deviceGUID: first.device.deviceGUID },
    (r) => void r.write('P-2', { entityType: 'payee', name: 'Cafe' }),
    () => 0,
  );
  return io;
}

async function load(onProgress?: (p: LoadProgress) => void) {
  const io = await withDiffs();
  return loadReplica(io, await readFolder(io, BUDGET), { device: 'Z', mode: 'resilient', onProgress });
}

describe('a load says how far it is', () => {
  it('reads the full file first, then counts each diff after it up to all of them', async () => {
    const told: LoadProgress[] = [];
    const { report } = await load((p) => told.push(p));
    expect(told[0]).toEqual({ step: 'read' });
    const changes = told.filter((p): p is Extract<LoadProgress, { step: 'changes' }> => p.step === 'changes');
    expect(changes[0]).toMatchObject({ step: 'changes', done: 0, total: report.diffsImported });
    expect(changes.at(-1)).toMatchObject({ step: 'changes', done: report.diffsImported, total: report.diffsImported });
    expect(changes.map((c) => c.done)).toEqual([...changes.map((c) => c.done)].sort((a, b) => a - b));
    expect(report.diffsImported).toBe(2);
    expect(changes.map((c) => c.done)).toEqual([0, 1, 2]);
  });

  it('names the full file as read, before any diff, while the diffs come in', async () => {
    const told: LoadProgress[] = [];
    const { replica } = await load((p) => told.push(p));
    const changes = told.filter((p): p is Extract<LoadProgress, { step: 'changes' }> => p.step === 'changes');
    const from = changes[0].from;
    expect(from).toBeDefined();
    expect(changes.every((c) => c.from === from)).toBe(true);
    // The diffs' payees are in the budget once it is read, and not in the full file it started from.
    expect(replica.entities.has('P-1')).toBe(true);
    expect(from?.has('P-1')).toBe(false);
    expect(from?.has('P-2')).toBe(false);
  });

  it('loads the same budget whether it is told or not, and whatever the listener throws', async () => {
    const plain = await load();
    const told = await load(() => {
      throw new Error('a screen failed');
    });
    expect(told.report.finalKnowledge).toBe(plain.report.finalKnowledge);
    expect([...told.replica.entities.entries()]).toEqual([...plain.replica.entities.entries()]);
  });
});
