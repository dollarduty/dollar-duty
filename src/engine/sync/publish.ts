// How this device publishes its device file and its diff to the folder.

import { APP_NAME, CLIENT_ID } from './client';
import { DEVICE_FORMAT_VERSION, type DeviceFile, diffFileName, serializeDiff, type SyncDiff } from './formats';
import { CURRENT_DATA_VERSION } from './model';
import type { Replica } from './replica';
import { formatVV } from './vv';
import { join, type SyncIO } from './io';
import type { FolderState } from './folder-state';

/**
 * This device in the folder. By default it writes no full snapshot as it syncs (like YNAB's own mobile apps); the one it
 * may hold is the budget it restored from a backup (restore.ts), or one `exchange` wrote when asked (snapshot.ts), which
 * its device file keeps naming.
 */
export interface Device {
  deviceGUID: string;
  shortDeviceId: string;
  friendlyName: string;
  /** knowledgeInFullBudgetFile of the Budget.yfull in this device's folder, if it restored one. */
  fullFile?: string | null;
}

export function partialDeviceFile(base: Device, replica: Replica): DeviceFile {
  return {
    formatVersion: DEVICE_FORMAT_VERSION,
    deviceGUID: base.deviceGUID,
    shortDeviceId: base.shortDeviceId,
    YNABVersion: APP_NAME,
    deviceType: 'Web',
    clientId: CLIENT_ID,
    friendlyName: base.friendlyName,
    // Other devices load from the best full file, so the one a restore wrote stays named until another device's is better.
    hasFullKnowledge: Boolean(base.fullFile),
    knowledge: formatVV(replica.knowledge),
    knowledgeInFullBudgetFile: base.fullFile ?? null,
    lastDataVersionFullyKnown: CURRENT_DATA_VERSION,
    // Null until a diff is imported, as desktop.
    highestDataVersionImported: replica.highestDataVersionImported,
  };
}

/**
 * Publishes this device's pending changes: the diff first (create-only, so a second writer with the
 * same id fails loudly instead of overwriting), then the device file. The device file only ever
 * claims knowledge the replica has really incorporated, because desktop's diff clean-up trusts it.
 */
export async function publish(
  io: SyncIO,
  state: FolderState,
  replica: Replica,
  me: Device,
  clock: () => number,
): Promise<{ file: string; diff: SyncDiff } | null> {
  const diff = replica.takeDiffToPublish(me.deviceGUID);
  if (!diff) return null;
  const file = diffFileName(diff.startVersion, diff.endVersion, me.shortDeviceId);
  await io.create(join(state.dataPath, me.deviceGUID, file), serializeDiff(diff, clock()));
  await saveDeviceFile(io, state, me, replica, 'write');
  return { file, diff };
}

/** Writes this device's file: `create` fails if the file is already there, `write` replaces it. */
export function saveDeviceFile(
  io: SyncIO,
  state: FolderState,
  me: Device,
  replica: Replica,
  how: 'create' | 'write',
): Promise<void> {
  return io[how](
    join(state.dataPath, 'devices', `${me.shortDeviceId}.ydevice`),
    JSON.stringify(partialDeviceFile(me, replica), null, '\t'),
  );
}
