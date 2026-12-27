// This app's devices as digits (0..9), so they spend none of YNAB 4's 26 (letters.ts pickNewDeviceId).
// Desktop only hands out A..Z and reads one-character device files.
import { describe, expect, it } from 'vitest';
import { CLIENT_ID, exchange, type MemoryIO, ReplacedError } from '../../src/engine/sync';
import { deviceIdentity } from '../../src/engine/budget/session/journal';
import { MemoryJournal } from '../support/journal';
import { backupName, parseBackupName } from '../../src/engine/sync/backups';
import { diffFileName, parseDiffFileName } from '../../src/engine/sync/formats';
import { firstFreeDigit, isYnabLetter, pickNewDeviceId } from '../../src/engine/sync/letters';
import { compareForSort, formatVV, parseVV } from '../../src/engine/sync/vv';
import { BUDGET, DATA, loadFixture } from '../support/fixture';

type Described = {
  shortDeviceId: string;
  deviceGUID: string;
  friendlyName: string;
  YNABVersion: string;
  deviceType: string;
  clientId?: string;
};
const ynabIos = {
  shortDeviceId: 'D',
  deviceGUID: 'G-D',
  friendlyName: 'iPhone',
  YNABVersion: 'iOS 3.4.3 (263)',
  deviceType: 'iPhone',
};
const ourDevice = (id: string, guid = `G-${id}`) => ({
  shortDeviceId: id,
  deviceGUID: guid,
  friendlyName: 'iPhone (web)',
  YNABVersion: 'Dollar Duty',
  deviceType: 'Web',
  clientId: CLIENT_ID,
});

/** The sample budget (desktop is A) with these devices registered too. */
function withDevices(devices: Described[]): MemoryIO {
  const io = loadFixture();
  for (const d of devices) {
    io.files.set(
      `${DATA}/devices/${d.shortDeviceId}.ydevice`,
      JSON.stringify({
        formatVersion: '1.2',
        hasFullKnowledge: false,
        knowledge: 'A-67',
        knowledgeInFullBudgetFile: null,
        lastDataVersionFullyKnown: '4.2',
        highestDataVersionImported: '4.2',
        ...d,
      }),
    );
  }
  return io;
}
const NOW = Date.parse('2026-11-19T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const join = (
  io: MemoryIO,
  deviceGUID: string | null = null,
  digitIds = true,
  more: { ask?: boolean; claim?: number; edit?: (r: { write(id: string, e: object): void }) => void } = {},
) =>
  exchange(
    io,
    BUDGET,
    {
      deviceGUID,
      newDeviceGUID: crypto.randomUUID().toUpperCase(),
      friendlyName: 'iPhone (web)',
      ask: more.ask,
      claim: more.claim,
    },
    more.edit ?? (() => undefined),
    () => NOW,
    { digitIds },
  );
/** Sets when each digit device's file last changed in the storage, as days before NOW; null leaves it without a time. */
function lastSynced(io: MemoryIO, daysAgo: Record<string, number | null>) {
  for (const [id, days] of Object.entries(daysAgo))
    if (days !== null) io.modified.set(`${DATA}/devices/${id}.ydevice`, new Date(NOW - days * DAY).toISOString());
}
const allTen = () => [...'0123456789'].map((id) => ourDevice(id));
const fresh = Object.fromEntries([...'0123456789'].map((id) => [id, 5]));

describe('choosing an id', () => {
  it('walks 0..9, then gives up', () => {
    expect(firstFreeDigit(new Set())).toBe('0');
    expect(firstFreeDigit(new Set(['0', '1', 'A']))).toBe('2');
    expect(firstFreeDigit(new Set('0123456789'))).toBeNull();
  });

  it('only single upper-case letters are YNAB4 letters', () => {
    expect(['A', 'Z'].map(isYnabLetter)).toEqual([true, true]);
    expect(['0', '9', 'AA', 'a', ''].map(isYnabLetter)).toEqual([false, false, false, false, false]);
  });

  it('only ever a digit when on, a letter when off', () => {
    expect(pickNewDeviceId(new Set(['A']), true)).toBe('0');
    expect(pickNewDeviceId(new Set(['A']), false)).toBe('B');
    expect(pickNewDeviceId(new Set([...'0123456789', 'A']), true)).toBeNull();
  });
});

describe('registering', () => {
  it('a new browser registers as 0, the next as 1, and spends no letter', async () => {
    const io = withDevices([]);
    const first = await join(io);
    expect(first.device.shortDeviceId).toBe('0');
    expect(io.files.has(`${DATA}/devices/0.ydevice`)).toBe(true);
    const second = await join(io);
    expect(second.device.shortDeviceId).toBe('1');
    expect(second.devices.devices.map((d) => [d.letter, d.usesLetter])).toEqual([
      ['0', false],
      ['1', false],
      ['A', true],
    ]);
    expect(second.devices.used).toBe(1);
  });

  it('a device that registered as 0 keeps it on the next sync', async () => {
    const io = withDevices([]);
    const first = await join(io);
    expect((await join(io, first.device.deviceGUID)).device.shortDeviceId).toBe('0');
  });

  it('a device of this app that holds a letter keeps it', async () => {
    expect((await join(withDevices([ourDevice('F')]), 'G-F')).device.shortDeviceId).toBe('F');
  });

  it('takes a digit in a budget YNAB phone app syncs to too', async () => {
    expect((await join(withDevices([ynabIos]))).device.shortDeviceId).toBe('0');
  });

  it('does not ask which device it is, though the budget has devices of this app', async () => {
    expect((await join(withDevices([ourDevice('0')]), null, true, { ask: true })).device.shortDeviceId).toBe('1');
  });

  it('takes a letter when digit ids are off', async () => {
    expect((await join(withDevices([]), null, false)).device.shortDeviceId).toBe('B');
  });

  it('25 letters plus digit devices is still not full', async () => {
    const letters = Array.from({ length: 24 }, (_, i) => ourDevice(String.fromCharCode(66 + i)));
    const usage = (await join(withDevices([...letters, ourDevice('0'), ourDevice('1')]))).devices;
    expect(usage).toMatchObject({ used: 25, level: 'warn' });
    expect(usage.devices.find((d) => d.thisBrowser)!.letter).toBe('2');
  });
});

describe('with all ten digits held', () => {
  it('takes over the digit idle longest, once idle 30 days, and holds a claim on it', async () => {
    const io = withDevices(allTen());
    lastSynced(io, { ...fresh, '3': 40, '7': 31 });
    const taken = await join(io);
    expect(taken.device).toMatchObject({ shortDeviceId: '3', deviceGUID: 'G-3' });
    expect(taken.claim).toBe(1);
    expect(io.files.has(`${DATA}/G-3/claim-1.json`)).toBe(true);
    expect(taken.devices.devices.find((d) => d.thisBrowser)!.letter).toBe('3');
  });

  it('then syncs as that digit, going on from its counter', async () => {
    const io = withDevices(allTen());
    lastSynced(io, { ...fresh, '3': 40 });
    await join(io);
    const next = await join(io, 'G-3', true, {
      claim: 1,
      edit: (r) => r.write('P-NEW', { entityType: 'payee', name: 'New' }),
    });
    expect(next.published).toMatch(/_3-1\.ydiff$/);
  });

  it('stops the browser that had it before that one writes anything', async () => {
    const io = withDevices(allTen());
    lastSynced(io, { ...fresh, '3': 40 });
    await join(io);
    const before = new Map(io.files);
    await expect(
      join(io, 'G-3', true, { edit: (r) => r.write('P-OLD', { entityType: 'payee', name: 'Old' }) }),
    ).rejects.toBeInstanceOf(ReplacedError);
    expect(io.files).toEqual(before);
  });

  it('takes nothing a browser synced in the last 30 days, and writes nothing', async () => {
    const io = withDevices(allTen());
    lastSynced(io, { ...fresh, '3': 29 });
    const before = new Map(io.files);
    await expect(join(io)).rejects.toThrow('All ten');
    expect(io.files).toEqual(before);
  });

  it("counts anything in the device's folder as use, and a file the storage gives no time as fresh", async () => {
    const io = withDevices(allTen());
    lastSynced(io, { ...fresh, '3': 40, '4': 40, '5': null });
    io.files.set(`${DATA}/G-3/0-1_3-1.ydiff`, '{}');
    io.modified.set(`${DATA}/G-3/0-1_3-1.ydiff`, new Date(NOW - 2 * DAY).toISOString());
    io.files.set(`${DATA}/G-4/Budget.yfull`, '{}');
    await expect(join(io)).rejects.toThrow('All ten');
  });

  it('never takes a digit device another app registered', async () => {
    const io = withDevices([...allTen().slice(1), { ...ourDevice('0'), clientId: undefined }]);
    lastSynced(io, { ...fresh, '0': 90 });
    await expect(join(io)).rejects.toThrow('All ten');
  });

  it('the browser keeps the claim the sync reports, so its next sync is not stopped', () => {
    const id = deviceIdentity(new MemoryJournal(), 'devices', () => 'GUID-NEW');
    id.remember('/YNAB/Two.ynab4', { deviceGUID: 'G-3', shortDeviceId: '3' }, 1);
    expect(id.claim('/YNAB/Two.ynab4')).toBe(1);
    id.remember('/YNAB/Two.ynab4', { deviceGUID: 'G-3', shortDeviceId: '3' });
    expect(id.claim('/YNAB/Two.ynab4')).toBe(1);
  });
});

describe('files desktop reads', () => {
  it('knowledge sorts digits before letters and round-trips', () => {
    const vv = new Map([
      ['Z', 1],
      ['B', 2],
      ['9', 3],
      ['A', 4],
      ['0', 5],
    ]);
    expect(formatVV(vv)).toBe('0-5,9-3,A-4,B-2,Z-1');
    expect(parseVV(formatVV(vv))).toEqual(vv);
  });

  it('a smaller id sorts later, as desktop orders diffs', () => {
    expect(compareForSort(new Map([['0', 1]]), new Map([['A', 1]]))).toBe(1);
  });

  it('diff names carry the digit', () => {
    const name = diffFileName(
      new Map([
        ['0', 3],
        ['A', 67],
      ]),
      new Map([
        ['0', 5],
        ['A', 67],
      ]),
      '0',
    );
    expect(name).toBe('0-3,A-67_0-5.ydiff');
    expect(parseDiffFileName(name)).toEqual({
      start: new Map([
        ['0', 3],
        ['A', 67],
      ]),
      end: new Map([
        ['0', 5],
        ['A', 67],
      ]),
      device: '0',
    });
  });

  it('backup names carry the digit', () => {
    const name = backupName(new Date('2026-11-19T10:00:00Z'), '0', 'ABCD-1234');
    expect(parseBackupName(name)).toMatchObject({ letter: '0', deviceGUID: 'ABCD-1234' });
  });
});
