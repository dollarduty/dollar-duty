// Taking back a device this app registered before (src/engine/sync/adopt.ts): the choice before registering, the claim,
// the counter going on from where the device left off, and the browser that lost its device stopping before it writes.
import { describe, expect, it } from 'vitest';
import {
  adoptDevice,
  ChooseDeviceError,
  exchange,
  type MemoryIO,
  ReplacedError,
  type SyncIO,
} from '../../src/engine/sync';
import { BUDGET, DATA, loadFixture } from '../support/fixture';

const fresh = (ask = true) => ({
  deviceGUID: null,
  newDeviceGUID: crypto.randomUUID().toUpperCase(),
  friendlyName: 'My iPhone',
  ask,
});
const nothing = () => undefined;
const add = (id: string) => (r: { write(id: string, e: object): void }) =>
  r.write(id, { entityType: 'payee', name: id });
const files = (io: MemoryIO, under: string) => [...io.files.keys()].filter((p) => p.startsWith(under)).sort();
/** The counters this device used, from its diffs' names: "<start>_<end>.ydiff", the end naming its own counter. */
const counters = (io: MemoryIO, guid: string, letter: string) =>
  files(io, `${DATA}/${guid}/`)
    .filter((p) => p.endsWith('.ydiff'))
    .map((p) => Number(new RegExp(`${letter}-(\\d+)`).exec(p.slice(p.lastIndexOf('_')))?.[1]));

describe('a browser with no device in the budget', () => {
  it('asks before it registers when the budget has devices of this app, and writes nothing', async () => {
    const io = loadFixture();
    const first = await exchange(io, BUDGET, fresh(false), nothing, Date.now);
    const before = new Map(io.files);
    const asked = exchange(io, BUDGET, fresh(), nothing, Date.now);
    await expect(asked).rejects.toBeInstanceOf(ChooseDeviceError);
    await expect(asked).rejects.toMatchObject({
      devices: [{ deviceGUID: first.device.deviceGUID, letter: 'B', name: 'My iPhone' }],
    });
    expect(io.files).toEqual(before);
  });

  it('registers at once when the only devices are desktop and other apps', async () => {
    const io = loadFixture();
    expect((await exchange(io, BUDGET, fresh(), nothing, Date.now)).device.shortDeviceId).toBe('B');
  });
});

describe('taking back a device', () => {
  it('goes on from the last counter the device published, even one its device file never recorded', async () => {
    const io = loadFixture();
    const first = await exchange(io, BUDGET, fresh(false), add('P-1'), Date.now);
    const guid = first.device.deviceGUID;
    // The next upload's diff arrives, then the connection drops before the device file says so.
    const cut: SyncIO = {
      list: (p) => io.list(p),
      read: (p) => io.read(p),
      create: (p, c) => io.create(p, c),
      write: () => Promise.reject(new Error('network lost')),
    };
    await expect(exchange(cut, BUDGET, { ...fresh(false), deviceGUID: guid }, add('P-2'), Date.now)).rejects.toThrow(
      'network lost',
    );
    const used = counters(io, guid, 'B');

    const taken = await adoptDevice(io, BUDGET, guid, { friendlyName: 'New iPhone' }, Date.now);
    expect(taken).toEqual({ deviceGUID: guid, shortDeviceId: 'B', claim: 1 });
    await exchange(io, BUDGET, { ...fresh(false), deviceGUID: guid, claim: 1 }, add('P-3'), Date.now);
    const after = counters(io, guid, 'B');
    expect(after.length).toBe(used.length + 1);
    expect(Math.min(...after.filter((c) => !used.includes(c)))).toBeGreaterThan(Math.max(...used));
  });

  it('stops the browser that had the device before it writes anything', async () => {
    const io = loadFixture();
    const old = await exchange(io, BUDGET, fresh(false), nothing, Date.now);
    const guid = old.device.deviceGUID;
    await adoptDevice(io, BUDGET, guid, { friendlyName: 'New iPhone' }, Date.now);
    const before = new Map(io.files);
    const stale = exchange(io, BUDGET, { ...fresh(false), deviceGUID: guid }, add('P-OLD'), Date.now);
    await expect(stale).rejects.toBeInstanceOf(ReplacedError);
    await expect(stale).rejects.toMatchObject({ letter: 'B' });
    expect(io.files).toEqual(before);
  });

  it('gives each of two browsers taking it its own claim, and only the newest syncs', async () => {
    const io = loadFixture();
    const guid = (await exchange(io, BUDGET, fresh(false), nothing, Date.now)).device.deviceGUID;
    // The second browser's claim lands between the first one reading the claims and creating its own.
    let raced = false;
    const racing: SyncIO = {
      list: (p) => io.list(p),
      read: (p) => io.read(p),
      write: (p, c) => io.write(p, c),
      create: async (p, c) => {
        if (!raced && p.includes('claim-')) {
          raced = true;
          await adoptDevice(io, BUDGET, guid, { friendlyName: 'Other' }, Date.now);
        }
        return io.create(p, c);
      },
    };
    const first = await adoptDevice(racing, BUDGET, guid, { friendlyName: 'Mine' }, Date.now);
    expect(first.claim).toBe(2);
    await expect(
      exchange(io, BUDGET, { ...fresh(false), deviceGUID: guid, claim: 1 }, nothing, Date.now),
    ).rejects.toBeInstanceOf(ReplacedError);
    await exchange(io, BUDGET, { ...fresh(false), deviceGUID: guid, claim: 2 }, add('P-X'), Date.now);
  });

  it('refuses a device that is not one of this app', async () => {
    const io = loadFixture();
    const desktop = JSON.parse(await io.read(`${DATA}/devices/A.ydevice`)).deviceGUID;
    await expect(adoptDevice(io, BUDGET, desktop, { friendlyName: 'x' }, Date.now)).rejects.toThrow(
      /no longer in this budget/,
    );
  });
});
