// A browser that lost its storage takes back its device instead of spending another of the budget's 26 letters
// (src/engine/sync/adopt.ts), through the budget as the screens use it. Only a browser on letters asks: with digit IDs
// (the default) a new device spends none of the 26, so these browsers keep to letters.
import { describe, expect, it } from 'vitest';
import { type MemoryIO, openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { BUDGET, DATA } from '../support/fixture';
import { assertOnlyOwnFilesChanged, ProtocolViolation, ValidatingIO } from '../harness/validator';
import { fixtureShapes } from '../support/validator-fixture';
import { Origin } from '../support/origin';
import { GROCERIES, sampleBudget } from '../support/sample-budget';

const onLetters = (origin: Origin) => ({ ...origin.tab(), digitIds: () => false });

const draft = (memo: string) => ({
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo,
  cleared: false,
  flag: null,
});
const letters = async (io: MemoryIO) =>
  (await openFolder(io, BUDGET, { as: 'desktop' })).devices.map((d) => d.letter).sort();
const memos = async (io: MemoryIO) =>
  [...(await openFolder(io, BUDGET, { as: 'desktop' })).entities.values()]
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone)
    .map((e) => e.memo);

/** A phone that registered and sent one transaction; then a browser on the same budget with nothing kept (a wiped one). */
async function wiped() {
  const io = sampleBudget();
  const before = new Origin(io);
  const old = createBudget(onLetters(before));
  old.open(BUDGET);
  await old.sync();
  old.change({ add: draft('before the wipe') });
  await old.sync();
  const after = createBudget(onLetters(new Origin(io)));
  await after.open(BUDGET);
  return { io, old, after };
}

describe('a browser that lost its storage', () => {
  it('asks which device it is before it takes a letter', async () => {
    const { io, after } = await wiped();
    expect(after.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'choose-device', devices: [{ letter: 'B', name: expect.any(String) }] },
    });
    expect(await letters(io)).toEqual(['A', 'B']);
  });

  it('takes its device back, keeps its letter, and its changes reach desktop', async () => {
    const { io, after } = await wiped();
    const status = after.view().status;
    if (status.problem?.kind !== 'choose-device') throw new Error('not asked');
    await after.opened().adoptDevice(status.problem.devices[0].deviceGUID);
    expect(after.view()).toMatchObject({ loaded: true, device: 'B', status: { kind: 'ok' } });
    after.change({ add: draft('after the wipe') });
    await after.sync();
    expect(await letters(io)).toEqual(['A', 'B']);
    expect(await memos(io)).toEqual(expect.arrayContaining(['before the wipe', 'after the wipe']));
  });

  it('can be a new device instead, and asks no more', async () => {
    const { io, after } = await wiped();
    await after.opened().registerNewDevice();
    expect(after.view()).toMatchObject({ device: 'C', status: { kind: 'ok' } });
    await after.sync();
    expect(await letters(io)).toEqual(['A', 'B', 'C']);
  });
});

describe('the browser whose device was taken', () => {
  it('registers as a new device and sends what waited on it, losing nothing', async () => {
    const { io, old, after } = await wiped();
    const status = after.view().status;
    if (status.problem?.kind !== 'choose-device') throw new Error('not asked');
    await after.opened().adoptDevice(status.problem.devices[0].deviceGUID);
    after.change({ add: draft('from the new browser') });
    await after.sync();

    old.change({ add: draft('from the old browser') });
    await old.sync();
    expect(old.view()).toMatchObject({ device: 'C', waiting: 0, status: { kind: 'ok' } });
    expect(await letters(io)).toEqual(['A', 'B', 'C']);
    expect(await memos(io)).toEqual(
      expect.arrayContaining(['before the wipe', 'from the new browser', 'from the old browser']),
    );
  });
});

describe('what taking a device back writes', () => {
  it('is only a claim in that device’s folder, then its own device file and diffs', async () => {
    const { io } = await wiped();
    const before = io.snapshot();
    const guarded = new ValidatingIO(io, { shapes: await fixtureShapes(), unverified: 'collect' });
    const after = createBudget(onLetters(new Origin(guarded)));
    await after.open(BUDGET);
    const status = after.view().status;
    if (status.problem?.kind !== 'choose-device') throw new Error('not asked');
    const device = status.problem.devices[0];
    await after.opened().adoptDevice(device.deviceGUID);
    after.change({ add: draft('after the wipe') });
    await after.sync();
    expect(after.view().status).toMatchObject({ kind: 'ok' });
    assertOnlyOwnFilesChanged(before, io.snapshot(), { deviceGUID: device.deviceGUID, shortDeviceId: device.letter });
    expect(guarded.writes.filter((w) => w.path.includes('claim-'))).toEqual([
      { op: 'create', path: `${DATA}/${device.deviceGUID}/claim-1.json` },
    ]);
  });

  it('is refused for a device this app did not write', async () => {
    const io = sampleBudget();
    const desktop = JSON.parse(await io.read(`${DATA}/devices/A.ydevice`)).deviceGUID;
    const guarded = new ValidatingIO(io, { shapes: await fixtureShapes(), unverified: 'collect' });
    await expect(guarded.create(`${DATA}/${desktop}/claim-1.json`, '{}')).rejects.toBeInstanceOf(ProtocolViolation);
  });
});
