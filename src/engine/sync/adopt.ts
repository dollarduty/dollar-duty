// Taking back a device this app registered before, so a browser that lost its storage does not spend another of the
// budget's 26 letters. The device keeps its GUID and letter: desktop refuses a letter whose GUID changes.
//
// Two browsers writing as one device would reuse its version stamps, and the second one's upload would look like it
// arrived. So taking a device writes a claim, claim-<n>.json in the device's own folder, created only if absent: of two
// browsers taking it at once, one gets each number. Before every publish the device checks that no claim newer than
// its own exists (ReplacedError otherwise): the browser that lost the device registers again as a new one.

import { isOurDevice } from './client';
import type { DeviceFile } from './formats';
import { readFolder } from './folder-state';
import { type BrowseIO, join, type SyncIO } from './io';
import { isDigitId } from './letters';

/** One of this app's devices in the budget, as the person picks it. */
export interface Adoptable {
  deviceGUID: string;
  letter: string;
  name: string;
  /** What the device last said it knows (its own counter is in it), or null. */
  knowledge: string | null;
}

/** A browser with no device in the budget, which has devices of this app it could be: it must choose before it registers. */
export class ChooseDeviceError extends Error {
  constructor(readonly devices: Adoptable[]) {
    super('Choose whether this browser is one of the devices already in the budget.');
  }
}

/** Another browser has taken this device since this one last synced. */
export class ReplacedError extends Error {
  constructor(readonly letter: string) {
    super(`Another browser now syncs as device ${letter}.`);
  }
}

const CLAIM = /^claim-(\d+)\.json$/;

/** The newest claim on the device in folder `guid`: 0 when none was ever made (the browser that registered it holds it). */
export async function topClaim(io: SyncIO, dataPath: string, guid: string): Promise<number> {
  const numbers = (await io.list(join(dataPath, guid))).map((n) => Number(CLAIM.exec(n)?.[1] ?? 0));
  return Math.max(0, ...numbers);
}

export const adoptable = (devices: DeviceFile[]): Adoptable[] =>
  devices
    .filter(isOurDevice)
    .map((d) => ({
      deviceGUID: d.deviceGUID,
      letter: d.shortDeviceId,
      name: d.friendlyName ?? '',
      knowledge: d.knowledge,
    }))
    .sort((a, b) => a.letter.localeCompare(b.letter));

/** Takes the device `guid` for this browser: writes the next claim on it and returns what to sync as. */
export async function adoptDevice(
  io: SyncIO,
  budgetPath: string,
  guid: string,
  me: { friendlyName: string },
  clock: () => number,
): Promise<{ deviceGUID: string; shortDeviceId: string; claim: number }> {
  for (;;) {
    const state = await readFolder(io, budgetPath);
    const device = state.devices.map((d) => d.device).find((d) => d.deviceGUID === guid);
    if (!device || !isOurDevice(device))
      throw new Error('That device is no longer in this budget. Sync again to choose.');
    const claim = await nextClaim(io, state.dataPath, guid, me.friendlyName, clock());
    if (claim === null) continue;
    return { deviceGUID: guid, shortDeviceId: device.shortDeviceId, claim };
  }
}

/**
 * Writes the next claim on the device in folder `guid` and returns its number; null when another browser took that
 * number first (it may have taken a newer one too, so look again).
 */
export async function nextClaim(
  io: SyncIO,
  dataPath: string,
  guid: string,
  by: string,
  at: number,
): Promise<number | null> {
  const claim = (await topClaim(io, dataPath, guid)) + 1;
  try {
    await io.create(
      join(dataPath, guid, `claim-${claim}.json`),
      JSON.stringify({ by, at: new Date(at).toISOString() }, null, '\t'),
    );
    return claim;
  } catch (e) {
    if ((await topClaim(io, dataPath, guid)) >= claim) return null;
    throw e;
  }
}

/** How long a digit device must have written nothing before a new browser takes it over: no browser still using it waits that long to sync. */
export const RECLAIM_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Of this app's digit devices, the one idle longest, if nothing of it changed in the storage for RECLAIM_IDLE_MS: not its
 * device file, nor a diff, full file or claim in its folder. A file the storage gives no time for counts as fresh, so a
 * device is taken only on the storage's word that it is idle.
 */
export async function idlestDigitDevice(
  io: BrowseIO,
  dataPath: string,
  devices: DeviceFile[],
  now: number,
): Promise<DeviceFile | null> {
  const deviceFiles = await io.entries(join(dataPath, 'devices'));
  let idlest: { device: DeviceFile; last: number } | null = null;
  for (const device of devices) {
    if (!isOurDevice(device) || !isDigitId(device.shortDeviceId)) continue;
    const own = deviceFiles.filter((e) => e.name === `${device.shortDeviceId}.ydevice`);
    const inFolder = (await io.entries(join(dataPath, device.deviceGUID))).filter((e) => !e.folder);
    const times = [...own, ...inFolder].map((e) => (e.modified ? Date.parse(e.modified) : Number.NaN));
    if (!own.length || times.some(Number.isNaN)) continue;
    const last = Math.max(...times);
    if (now - last >= RECLAIM_IDLE_MS && (!idlest || last < idlest.last)) idlest = { device, last };
  }
  return idlest?.device ?? null;
}
