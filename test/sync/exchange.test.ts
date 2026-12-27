// One exchange with a budget folder as this browser's device (src/engine/sync/exchange.ts): registering,
// publishing, keeping the device file honest, the budget's device letters, and finding budgets.
import { describe, expect, it } from 'vitest';
import { exchange, findBudgets, MemoryIO, openFolder, StoreFailure, type SyncIO } from '../../src/engine/sync';
import { BUDGET, DATA, loadFixture } from '../support/fixture';

/** This phone joining the budget, as a browser that has never synced it: a fresh GUID each time. */
const phone = () => ({ deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'My iPhone' });
const nothing = () => undefined;
const letters = async (io: MemoryIO) =>
  (await openFolder(io, BUDGET, { as: 'phone' })).devices.map((d) => d.letter).sort();

describe('registering', () => {
  it("takes the first free letter once, leaving the desktop's device file alone", async () => {
    const io = loadFixture();
    const desktopFile = io.files.get(`${DATA}/devices/A.ydevice`);
    const first = await exchange(io, BUDGET, phone(), nothing, Date.now);
    expect(first.device).toMatchObject({ shortDeviceId: 'B', friendlyName: 'My iPhone' });
    expect(first.published).toBeNull();
    expect(JSON.parse(io.files.get(`${DATA}/devices/B.ydevice`)!)).toMatchObject({
      deviceGUID: first.device.deviceGUID,
      hasFullKnowledge: false,
      knowledge: 'A-67',
      YNABVersion: 'Dollar Duty',
    });
    expect(io.files.get(`${DATA}/devices/A.ydevice`)).toBe(desktopFile);

    const again = await exchange(io, BUDGET, { ...phone(), deviceGUID: first.device.deviceGUID }, nothing, Date.now);
    expect(again.device).toEqual(first.device);
    expect(await letters(io)).toEqual(['A', 'B']);
  });

  it('registers under the GUID the caller kept, and is that device again after a cut-off', async () => {
    const io = loadFixture();
    const cutAfterRegistering: SyncIO = {
      list: (p) => io.list(p),
      read: (p) => io.read(p),
      write: async () => Promise.reject(new Error('network lost')),
      create: (p, c) => io.create(p, c),
    };
    const joining = { ...phone(), newDeviceGUID: 'KEPT-GUID' };
    await expect(
      exchange(cutAfterRegistering, BUDGET, joining, (r) => r.write('T-NEW', { entityType: 'transaction' }), Date.now),
    ).rejects.toThrow('network lost');
    const again = await exchange(io, BUDGET, joining, nothing, Date.now);
    expect(again.device).toMatchObject({ deviceGUID: 'KEPT-GUID', shortDeviceId: 'B' });
    expect(await letters(io)).toEqual(['A', 'B']);
  });

  it('takes the next letter when another phone took this one in the meantime', async () => {
    const io = loadFixture();
    // Another phone registers as B between this phone reading the folder and writing its own file.
    const racing: SyncIO = {
      list: (p) => io.list(p),
      read: (p) => io.read(p),
      write: (p, c) => io.write(p, c),
      create: async (p, c) => {
        if (p.endsWith('/devices/B.ydevice') && !io.files.has(p))
          io.files.set(
            p,
            JSON.stringify({
              formatVersion: '1.2',
              deviceGUID: 'OTHER-PHONE',
              shortDeviceId: 'B',
              hasFullKnowledge: false,
              knowledge: 'A-67',
            }),
          );
        return io.create(p, c);
      },
    };
    const { device } = await exchange(racing, BUDGET, phone(), nothing, Date.now);
    expect(device.shortDeviceId).toBe('C');
    expect(JSON.parse(io.files.get(`${DATA}/devices/B.ydevice`)!).deviceGUID).toBe('OTHER-PHONE');
    expect(JSON.parse(io.files.get(`${DATA}/devices/C.ydevice`)!).deviceGUID).toBe(device.deviceGUID);
  });

  it('still fails when the device file could not be written for another reason', async () => {
    const io = loadFixture();
    const offline: SyncIO = {
      ...io,
      list: (p) => io.list(p),
      read: (p) => io.read(p),
      write: (p, c) => io.write(p, c),
      create: async () => Promise.reject(new Error('network lost')),
    };
    await expect(exchange(offline, BUDGET, phone(), nothing, Date.now)).rejects.toThrow('network lost');
  });

  it('waits for a device file it cannot read (its diffs are out of sight), and never takes its letter', async () => {
    const io = loadFixture();
    io.files.set(`${DATA}/devices/B.ydevice`, '{ half written');
    await expect(exchange(io, BUDGET, phone(), nothing, Date.now)).rejects.toThrow(/still syncing/);
    expect(io.files.has(`${DATA}/devices/C.ydevice`)).toBe(false);
    io.files.set(
      `${DATA}/devices/B.ydevice`,
      JSON.stringify({
        formatVersion: '1.2',
        deviceGUID: 'OTHER-PHONE',
        shortDeviceId: 'B',
        hasFullKnowledge: false,
        knowledge: 'A-67',
      }),
    );
    expect((await exchange(io, BUDGET, phone(), nothing, Date.now)).device.shortDeviceId).toBe('C');
  });

  it('says the connection dropped when a diff could not be fetched, not that the folder is still syncing', async () => {
    const io = loadFixture();
    // Another device publishes a diff the snapshot doesn't cover, so this phone has to fetch it.
    await exchange(
      io,
      BUDGET,
      { ...phone(), friendlyName: 'Other' },
      (r) => r.write('T-OTHER', { entityType: 'transaction', memo: 'from the other device' }),
      Date.now,
    );
    const dropping: SyncIO = {
      ...io,
      list: (p) => io.list(p),
      write: (p, c) => io.write(p, c),
      create: (p, c) => io.create(p, c),
      read: (p) => (p.endsWith('.ydiff') ? Promise.reject(new StoreFailure('transport', 'network lost')) : io.read(p)),
    };
    await expect(exchange(dropping, BUDGET, phone(), nothing, Date.now)).rejects.toMatchObject({ kind: 'transport' });
  });

  it('says so when all 26 letters are taken', async () => {
    const io = loadFixture();
    for (let i = 1; i < 26; i++) {
      const letter = String.fromCharCode(65 + i);
      io.files.set(
        `${DATA}/devices/${letter}.ydevice`,
        JSON.stringify({
          formatVersion: '1.2',
          deviceGUID: `G-${letter}`,
          shortDeviceId: letter,
          hasFullKnowledge: false,
          knowledge: 'A-67',
        }),
      );
    }
    await expect(exchange(io, BUDGET, phone(), nothing, Date.now)).rejects.toThrow(/26 devices/);
  });
});

describe('reading', () => {
  it("lists a device's folder before reading its snapshot, so a store can tell whether what it has is current", async () => {
    const io = loadFixture();
    const calls: string[] = [];
    const recording: SyncIO = {
      list: (p) => {
        calls.push(`list ${p}`);
        return io.list(p);
      },
      read: (p) => {
        calls.push(`read ${p}`);
        return io.read(p);
      },
      write: (p, c) => io.write(p, c),
      create: (p, c) => io.create(p, c),
    };
    await exchange(recording, BUDGET, phone(), nothing, Date.now);
    const snapshot = calls.findIndex((c) => c.startsWith('read ') && c.endsWith('/Budget.yfull'));
    const folder = calls[snapshot].slice('read '.length, -'/Budget.yfull'.length);
    expect(snapshot).toBeGreaterThan(-1);
    expect(calls.slice(0, snapshot)).toContain(`list ${folder}`);
  });
});

describe('publishing', () => {
  it("publishes what `edit` changed as this device's diff, and returns what it returned", async () => {
    const io = loadFixture();
    const { device } = await exchange(io, BUDGET, phone(), nothing, Date.now);
    const result = await exchange(
      io,
      BUDGET,
      { ...phone(), deviceGUID: device.deviceGUID },
      (replica) => {
        replica.write('NOTE-1', { entityType: 'payee', name: 'Corner Cafe', enabled: true });
        return 'edited';
      },
      Date.now,
    );
    expect(result.edited).toBe('edited');
    expect(result.published).toBe('A-67,B-0_B-1.ydiff');
    expect(JSON.parse(io.files.get(`${DATA}/${device.deviceGUID}/${result.published}`)!).items[0]).toMatchObject({
      entityId: 'NOTE-1',
      entityVersion: 'B-1',
    });
    expect(result.entities.get('NOTE-1')).toMatchObject({ name: 'Corner Cafe' });
    expect(JSON.parse(io.files.get(`${DATA}/devices/B.ydevice`)!).knowledge).toBe('A-67,B-1');
  });

  it('brings the device file up to date when there is nothing to publish', async () => {
    const io = loadFixture();
    const { device } = await exchange(io, BUDGET, phone(), nothing, Date.now);
    const me = { ...phone(), deviceGUID: device.deviceGUID };
    io.files.set(
      `${DATA}/ACD9E8B4-8F14-601D-3F15-9A4E22298986/A-67_A-68.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: 'A-67',
        endVersion: 'A-68',
        items: [{ entityType: 'payee', entityId: 'P1', entityVersion: 'A-68', name: 'Grocer' }],
      }),
    );
    const before = io.files.get(`${DATA}/devices/B.ydevice`);
    await exchange(io, BUDGET, me, nothing, Date.now);
    expect(JSON.parse(io.files.get(`${DATA}/devices/B.ydevice`)!).knowledge).toBe('A-68');
    // Nothing new since: the file is left as it is.
    const now = io.files.get(`${DATA}/devices/B.ydevice`);
    expect(now).not.toBe(before);
    await exchange(io, BUDGET, me, nothing, Date.now);
    expect(io.files.get(`${DATA}/devices/B.ydevice`)).toBe(now);
  });
});

describe("the budget's devices", () => {
  it('lists every device by letter, this one included and marked', async () => {
    const io = loadFixture();
    const { devices } = await exchange(io, BUDGET, phone(), nothing, Date.now);
    expect(devices).toMatchObject({
      used: 2,
      limit: 26,
      level: 'ok',
      devices: [
        { letter: 'A', name: expect.any(String), kind: 'desktop', thisBrowser: false },
        { letter: 'B', name: 'My iPhone', kind: 'ours', thisBrowser: true },
      ],
    });
  });
});

describe('finding budgets', () => {
  it('finds the budgets in the YNAB folder and in folders directly inside it, by name', async () => {
    const io = loadFixture();
    loadFixture(io, '/YNAB/Family/Shared~11111111.ynab4');
    loadFixture(io, '/YNAB/Family/Deeper/Hidden~22222222.ynab4');
    loadFixture(io, '/Elsewhere/Other~33333333.ynab4');
    io.files.set('/YNAB/notes.txt', 'not a budget');
    expect(await findBudgets(io)).toEqual([
      { path: '/YNAB/Family/Shared~11111111.ynab4', name: 'Shared', kind: 'budget', edited: null },
      { path: BUDGET, name: 'Test', kind: 'budget', edited: null },
    ]);
  });

  it('dates a budget by the newest device file, which every device rewrites when it syncs', async () => {
    const io = loadFixture();
    io.modified.set(`${DATA}/devices/A.ydevice`, '2026-10-01T10:00:00Z');
    io.files.set(`${DATA}/devices/B.ydevice`, '{}');
    io.modified.set(`${DATA}/devices/B.ydevice`, '2026-10-17T08:30:00Z');
    expect((await findBudgets(io))[0].edited).toBe('2026-10-17T08:30:00Z');
  });

  it('finds none when there is no YNAB folder', async () => {
    expect(await findBudgets(new MemoryIO())).toEqual([]);
  });

  it("lists one folder's budgets and folders, for budgets kept elsewhere", async () => {
    const io = loadFixture(new MemoryIO(), '/Elsewhere/Other~33333333.ynab4');
    io.files.set('/Elsewhere/Archive/old.txt', 'x');
    io.files.set('/Elsewhere/readme.txt', 'x');
    expect(await findBudgets(io, '/Elsewhere')).toEqual([
      { path: '/Elsewhere/Archive', name: 'Archive', kind: 'folder', edited: null },
      { path: '/Elsewhere/Other~33333333.ynab4', name: 'Other', kind: 'budget', edited: null },
    ]);
  });
});
