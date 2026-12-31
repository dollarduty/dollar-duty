// A budget folder older than what this device already sent (I4): Dropbox's app has not caught up, or an older copy was
// put in its place. This device's own file there is just as old, so only what the device itself kept can tell. Writing
// to such a folder uses this device's version stamps twice, and every device that has the first skips the second.
import { describe, expect, it } from 'vitest';
import { exchange, type MemoryIO, MemoryIO as Memory, openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { BUDGET, DATA, DESKTOP, loadFixture } from '../support/fixture';
import { Origin } from '../support/origin';
import { add } from '../support/phone';
import { sampleBudget } from '../support/sample-budget';
import { FlakyIO } from '../sync/sim';

const filesOf = (io: MemoryIO) => new Map(io.files);
/** The folder's files become `files`: an older copy put in its place, or the newer one arriving. */
function become(io: MemoryIO, files: Map<string, string>) {
  io.files.clear();
  for (const [path, text] of files) io.files.set(path, text);
}

function phoneOn(io: MemoryIO, folder: MemoryIO = io) {
  const origin = new Origin(folder);
  // No full file or backup of its own: the diffs are what is looked at here.
  const env = { ...origin.tab(), fullFiles: () => false };
  const budget = createBudget(env);
  const enter = async (memo: string) => {
    budget.change(add({ memo }));
    await budget.sync();
    // The backup after a sync takes the lock in its turn: let it land before the folder is changed.
    await env.exclusive(async () => undefined);
  };
  return { origin, budget, enter };
}

const open = async (io: MemoryIO) => {
  const phone = phoneOn(io);
  phone.budget.open(BUDGET);
  await phone.budget.sync();
  return phone;
};

/** The memos desktop has once it loads the folder, those of these tests only. */
const onDesktop = async (io: MemoryIO) =>
  [...(await openFolder(io, BUDGET, { as: 'desktop' })).entities.values()]
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone && e.memo)
    .map((e) => e.memo)
    .sort();

const refused = { kind: 'error', problem: { kind: 'failed', reason: expect.stringMatching(/older than what this/) } };

/** Desktop's Compact Budget: the budget goes to a new data folder, with desktop its only device. */
function compact(io: MemoryIO) {
  const meta = JSON.parse(io.files.get(`${BUDGET}/Budget.ymeta`)!);
  const to = `${BUDGET}/data2~22222222`;
  for (const [k, v] of [...io.files])
    if (k.startsWith(`${DESKTOP}/`) || k === `${DATA}/devices/A.ydevice`) io.files.set(k.replace(DATA, to), v);
  io.files.set(`${BUDGET}/Budget.ymeta`, JSON.stringify({ ...meta, relativeDataFolderName: 'data2~22222222' }));
}

describe('a folder older than what this device already sent', () => {
  it('is not written to, and once it has caught up what waited goes up and nothing is lost', async () => {
    const io = sampleBudget();
    const { budget, enter } = await open(io);
    await enter('one');
    const stale = filesOf(io);
    await enter('two');
    const current = filesOf(io);

    become(io, stale);
    await enter('three');
    expect(budget.view()).toMatchObject({ waiting: 1, status: refused });
    expect(filesOf(io)).toEqual(stale);

    become(io, current);
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(await onDesktop(io)).toEqual(['one', 'three', 'two']);
  });

  it('is told from the current one also after signing out and in', async () => {
    const io = sampleBudget();
    const { budget, enter } = await open(io);
    await enter('one');
    const stale = filesOf(io);
    await enter('two');
    budget.forget();
    become(io, stale);
    await budget.open(BUDGET);
    await enter('three');
    expect(budget.view()).toMatchObject({ waiting: 1, status: refused });
    expect(filesOf(io)).toEqual(stale);
  });

  it('is not registered in again when it is from before this device was in it', async () => {
    const io = sampleBudget();
    const before = filesOf(io);
    const { budget, enter } = await open(io);
    await enter('one');
    const current = filesOf(io);

    become(io, before);
    await enter('two');
    expect(budget.view()).toMatchObject({ waiting: 1, status: refused });
    expect(filesOf(io)).toEqual(before);

    become(io, current);
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, device: '0', status: { kind: 'ok' } });
    expect(await onDesktop(io)).toEqual(['one', 'two']);
  });

  it('is given none of the settings that wait for the budget either', async () => {
    const io = sampleBudget();
    const { budget, enter } = await open(io);
    const stale = filesOf(io);
    await enter('one');
    const current = filesOf(io);
    become(io, stale);
    budget.opened().keepSettings({ saveOnEnter: true }, {});
    await budget.sync();
    expect(filesOf(io)).toEqual(stale);

    become(io, current);
    await budget.sync();
    expect([...io.files.keys()].filter((p) => p.includes('/dollar-duty.settings.'))).toHaveLength(1);
  });

  it('is seen through numbers the load itself spent settling a conflict', async () => {
    const io = loadFixture();
    const joining = { deviceGUID: null, newDeviceGUID: 'PHONE', friendlyName: 'phone' };
    const first = await exchange(
      io,
      BUDGET,
      joining,
      (r) => r.write('P', { entityType: 'payee', name: 'a' }),
      Date.now,
    );
    const stale = filesOf(io);
    const me = { ...joining, deviceGUID: 'PHONE' };
    const { reached } = await exchange(
      io,
      BUDGET,
      { ...me, reached: first.reached },
      (r) => r.write('P', { name: 'b' }),
      Date.now,
    );
    expect([first.reached.stamp, reached.stamp]).toEqual(['B-1', 'B-2']);

    // In the older copy desktop made the same payee without having seen this one: loading it settles that as B-2.
    become(io, stale);
    io.files.set(
      `${DESKTOP}/A-67_A-68.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: 'A-67',
        endVersion: 'A-68',
        items: [{ entityType: 'payee', entityId: 'P', entityVersion: 'A-68', name: 'c', isTombstone: false }],
      }),
    );
    const files = filesOf(io);
    await expect(exchange(io, BUDGET, { ...me, reached }, () => undefined, Date.now)).rejects.toThrow(
      /\(B-2, the folder has B-1\)/,
    );
    expect(filesOf(io)).toEqual(files);
  });
});

describe('what is not an older folder', () => {
  it('a budget desktop compacted into a new data folder: this device registers there and sends what waits', async () => {
    const io = sampleBudget();
    const { budget, enter } = await open(io);
    await enter('one');
    compact(io);
    await enter('two');
    expect(budget.view()).toMatchObject({ waiting: 0, device: '0', status: { kind: 'ok' } });
    expect(await onDesktop(io)).toContain('two');
    // And how far it got counts from there: the new data folder's older copy is refused too.
    const stale = filesOf(io);
    await enter('three');
    become(io, stale);
    await enter('four');
    expect(budget.view()).toMatchObject({ waiting: 1, status: refused });
  });

  it('a device that kept nothing of how far it got: it syncs as before, and keeps it from then on', async () => {
    const io = sampleBudget();
    const { origin, budget, enter } = await open(io);
    await enter('one');
    const key = 'dollar-duty.devices';
    const kept = JSON.parse(origin.data.get(key)!);
    const { reached, ...earlier } = kept[BUDGET];
    expect(reached).toEqual({ dataFolder: 'data1~D830554C', stamp: '0-1' });
    origin.data.set(key, JSON.stringify({ [BUDGET]: earlier }));

    const stale = filesOf(io);
    await enter('two');
    expect(budget.view()).toMatchObject({ waiting: 0, device: '0', status: { kind: 'ok' } });
    become(io, stale);
    await enter('three');
    expect(budget.view()).toMatchObject({ waiting: 1, status: refused });
  });

  it('an upload cut off once its diff had landed: it is found there and not sent twice', async () => {
    for (const cut of [(p: string) => p.endsWith('.ydiff'), (p: string) => p.includes('/devices/')]) {
      const io = sampleBudget();
      const flaky = new FlakyIO(io);
      const { budget, enter } = phoneOn(io, flaky as unknown as MemoryIO);
      budget.open(BUDGET);
      await budget.sync();
      await enter('one');
      flaky.cutNext(cut, 'after');
      await enter('two');
      expect(budget.view().status.kind).toBe('error');
      await enter('three');
      expect(budget.view()).toMatchObject({ waiting: 0, device: '0', status: { kind: 'ok' } });
      expect(await onDesktop(io)).toEqual(['one', 'three', 'two']);
    }
  });

  it('a version of the budget this device restored itself, though it has fewer of its changes', async () => {
    const io = sampleBudget();
    const { budget, enter } = await open(io);
    await budget.opened().backupNow();
    const [backup] = await budget.opened().backups();
    await enter('one');
    await budget.opened().restore(backup);
    await enter('two');
    expect(budget.view()).toMatchObject({ waiting: 0, device: 'A', status: { kind: 'ok' } });
    expect(await onDesktop(io)).toEqual(['two']);
  });

  it('a folder where another device holds this one’s number: the two registered at once, and this one does again', async () => {
    const io = sampleBudget();
    const other = new Memory();
    become(other, filesOf(io));
    const { budget, enter } = await open(io);
    await open(other);
    // Of two files made for one number, the folder keeps the other device's.
    become(io, filesOf(other));
    await enter('one');
    expect(budget.view()).toMatchObject({ waiting: 0, device: '1', status: { kind: 'ok' } });
    expect(await onDesktop(io)).toEqual(['one']);
  });
});
