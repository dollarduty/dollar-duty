// How many of YNAB 4's 26 device letters a budget uses, and which device is which (rules
// W1 and W3), as the phone learns it when it syncs. Device files as real ones look.
import { describe, expect, it } from 'vitest';
import { CLIENT_ID, exchange, LETTER_LIMIT, type MemoryIO } from '../../src/engine/sync';
import { BUDGET, DATA, loadFixture } from '../support/fixture';

type Described = {
  shortDeviceId: string;
  deviceGUID: string;
  friendlyName: string;
  YNABVersion: string;
  deviceType: string;
};
const desktopMac = {
  shortDeviceId: 'C',
  deviceGUID: 'G-C',
  friendlyName: 'Sams-MacBook',
  YNABVersion: 'Desktop version: YNAB 4 v4.3.855 (com.ynab.YNAB4.LiveCaptive), AIR Version: 4.0.0.1390',
  deviceType: 'Desktop (AIR), OS:Mac OS 26.5.1',
};
const desktopWin = {
  shortDeviceId: 'B',
  deviceGUID: 'G-B',
  friendlyName: 'DESKTOP-GIPROU8',
  YNABVersion: 'Desktop version: YNAB 4 v4.3.855',
  deviceType: 'Desktop (AIR), OS:Windows 8',
};
const ynabIos = {
  shortDeviceId: 'D',
  deviceGUID: 'G-D',
  friendlyName: 'iPhone',
  YNABVersion: 'iOS 3.4.3 (263)',
  deviceType: 'iPhone',
};
const ourDevice = (letter: string, guid = `G-${letter}`) => ({
  shortDeviceId: letter,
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
/** Devices B, C, … up to `n` devices in all with desktop's A. */
const upTo = (n: number) => Array.from({ length: n - 1 }, (_, i) => ourDevice(String.fromCharCode(66 + i)));
const sync = async (io: MemoryIO) =>
  (
    await exchange(
      io,
      BUDGET,
      { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'iPhone (web)' },
      () => undefined,
      Date.now,
    )
  ).devices;

describe('letter usage', () => {
  it('names each kind of device and marks this browser, in letter order', async () => {
    const usage = await sync(withDevices([ourDevice('F'), ynabIos, desktopMac, desktopWin]));
    expect(usage.devices.map(({ letter, name, kind, thisBrowser }) => ({ letter, name, kind, thisBrowser }))).toEqual([
      { letter: 'A', name: expect.any(String), kind: 'desktop', thisBrowser: false },
      { letter: 'B', name: 'DESKTOP-GIPROU8', kind: 'desktop', thisBrowser: false },
      { letter: 'C', name: 'Sams-MacBook', kind: 'desktop', thisBrowser: false },
      { letter: 'D', name: 'iPhone', kind: 'ynab-app', thisBrowser: false },
      { letter: 'E', name: 'iPhone (web)', kind: 'ours', thisBrowser: true },
      { letter: 'F', name: 'iPhone (web)', kind: 'ours', thisBrowser: false },
    ]);
    expect(usage).toMatchObject({ used: 6, limit: LETTER_LIMIT, level: 'ok' });
  });

  it('calls a device it does not recognise "other"', async () => {
    const usage = await sync(
      withDevices([{ shortDeviceId: 'B', deviceGUID: 'x', friendlyName: '', YNABVersion: '', deviceType: '' }]),
    );
    expect(usage.devices.find((d) => d.letter === 'B')!.kind).toBe('other');
  });

  it('warns from 20 (W3)', async () => {
    expect((await sync(withDevices(upTo(18)))).level).toBe('ok');
    expect((await sync(withDevices(upTo(19)))).level).toBe('warn');
    expect((await sync(withDevices(upTo(24)))).level).toBe('warn');
  });

  it('full at 26 (W3)', async () => {
    expect(LETTER_LIMIT).toBe(26);
    expect(await sync(withDevices(upTo(25)))).toMatchObject({ used: 26, level: 'full' });
  });
});
