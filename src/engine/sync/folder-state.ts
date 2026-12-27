// The folder as one read of it: its devices, its diffs, and the snapshot a load starts from.

import { type DeviceFile, parseDevice, parseDiffFileName, parseMeta } from './formats';
import { compareDataVersions } from './model';
import type { PlanInput } from './replica';
import { compareForSort, parseVV } from './vv';
import { join, type SyncIO } from './io';

export interface DeviceEntry {
  file: string;
  device: DeviceFile;
}

export interface FolderState {
  budgetPath: string;
  dataPath: string;
  devices: DeviceEntry[];
  /** Device files desktop would refuse (it throws on the first one and cannot open the budget). */
  unreadableDevices: { file: string; error: string }[];
}

export async function readFolder(io: SyncIO, budgetPath: string): Promise<FolderState> {
  const meta = parseMeta(await io.read(join(budgetPath, 'Budget.ymeta')));
  const dataPath = join(budgetPath, meta.relativeDataFolderName);
  const devices: DeviceEntry[] = [];
  const unreadableDevices: FolderState['unreadableDevices'] = [];
  const names = (await io.list(join(dataPath, 'devices'))).filter(
    // Desktop only reads one-character file names.
    (name) => name.toLowerCase().endsWith('.ydevice') && name.slice(0, -'.ydevice'.length).length <= 1,
  );
  // Read together, sorted out in listing order.
  const read = await Promise.all(
    names.map(async (name) => {
      try {
        return { file: name, device: parseDevice(await io.read(join(dataPath, 'devices', name))) } as DeviceEntry;
      } catch (e) {
        return { file: name, error: String(e) } as { file: string; error: string };
      }
    }),
  );
  for (const r of read) {
    if ('device' in r) devices.push(r);
    else unreadableDevices.push(r);
  }
  return { budgetPath, dataPath, devices, unreadableDevices };
}

/**
 * The full files desktop would open the budget from: devices that claim a full snapshot whose
 * data version is not behind what they imported, best first.
 */
export function snapshotCandidates(devices: DeviceFile[]): DeviceFile[] {
  return devices
    .filter(
      (d) =>
        d.hasFullKnowledge &&
        d.knowledgeInFullBudgetFile != null &&
        (d.lastDataVersionFullyKnown == null ||
          d.highestDataVersionImported == null ||
          compareDataVersions(d.lastDataVersionFullyKnown, d.highestDataVersionImported) >= 0),
    )
    .sort((a, b) => {
      const v = compareDataVersions(a.lastDataVersionFullyKnown, b.lastDataVersionFullyKnown);
      if (v) return -v;
      // biome-ignore lint/style/noNonNullAssertion: kept as before; a malformed knowledge string fails as it always has
      return -compareForSort(parseVV(a.knowledgeInFullBudgetFile)!, parseVV(b.knowledgeInFullBudgetFile)!);
    });
}

export interface DiffRef {
  path: string;
  file: string;
  folderDevice: string;
}

/** Every diff file in every registered device's folder, in desktop's order. */
export async function listDiffs(io: SyncIO, state: FolderState): Promise<PlanInput<DiffRef>[]> {
  const perDevice = await Promise.all(
    state.devices.map(async ({ device }) => {
      const folder = join(state.dataPath, device.deviceGUID);
      const inFolder: PlanInput<DiffRef>[] = [];
      for (const file of await io.list(folder)) {
        const name = parseDiffFileName(file);
        if (!name) continue;
        inFolder.push({ name, ref: { path: join(folder, file), file, folderDevice: device.shortDeviceId } });
      }
      inFolder.sort((a, b) => compareForSort(a.name.start, b.name.start) || compareForSort(a.name.end, b.name.end));
      return inFolder;
    }),
  );
  return perDevice.flat();
}
