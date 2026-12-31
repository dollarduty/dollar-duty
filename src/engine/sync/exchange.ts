// This browser as a device of the budget.

import type { DeviceFile } from './formats';
import type { Entity } from './model';
import type { Editing, Replica } from './replica';
import { formatStamp, formatVV, get, Knowledge, parseStamp, parseVV } from './vv';
import type { BrowseIO, SyncIO } from './io';
import { restoreArchives } from './archive';
import { type FolderState, readFolder } from './folder-state';
import { loadReplica, type LoadOptions, type LoadReport } from './load';
import { adoptable, ChooseDeviceError, idlestDigitDevice, nextClaim, ReplacedError, topClaim } from './adopt';
import { CLIENT_ID } from './client';
import { LETTER_LIMIT, pickNewDeviceId, type LetterUsage, letterUsage } from './letters';
import { type Device, publish, saveDeviceFile } from './publish';
import { type CleanupIO, type CleanupOutcome, cleanUpDiffs, saveSnapshot, type SnapshotOutcome } from './snapshot';

export interface Exchanged<T> {
  device: Device;
  /** The diff published, if `edit` changed anything. */
  published: string | null;
  /** The budget after the exchange: what every device will have once it syncs. */
  entities: Map<string, Entity>;
  /** What the budget after the exchange includes, as a knowledge string ("A-67,B-3"). */
  knowledge: string;
  /** The budget's devices, this one included. */
  devices: LetterUsage;
  /** What `edit` returned. */
  edited: T;
  /** This device's own changes that lost to a concurrent change in this exchange: each one's stamp and entity. */
  lost: { stamp: string; entityId: string }[];
  /** How far this device's own changes are in the folder now, to keep for the next exchange. */
  reached: Reached;
  /** The claim this browser holds on its device (adopt.ts), to keep for the next exchange: 0 for the browser that registered it. */
  claim: number;
  /** What became of this device's full file, when one was asked for (snapshot.ts); null when not. */
  snapshot: SnapshotOutcome | null;
  /** What the clean-up of old diffs did, when one was asked for (snapshot.ts cleanUpDiffs); null when not. */
  cleanup: CleanupOutcome | null;
  /** Diffs this exchange put back from this device's archives, because the load could not start from a full file covering them. */
  restored: string[];
}

/** How far a device's own changes are known to have reached a budget's folder. */
export interface Reached {
  /** The data folder's name: a budget moved to another one (Compact Budget, Fresh Start, a restore) starts again. */
  dataFolder: string;
  /** The device's id and its highest change there ("0-6"). */
  stamp: string;
}

/** Who this browser is in a budget, as far as it knows. */
export interface Joining {
  /** The device it synced as, if any. */
  deviceGUID: string | null;
  /**
   * The GUID to register under if the folder has no device `deviceGUID`, an upper-case GUID like desktop's. A caller that
   * keeps it until an exchange returns makes a registration cut off part-way the same device on the next try, instead of
   * one more letter.
   */
  newDeviceGUID: string;
  friendlyName: string;
  /**
   * Whether a browser with no device here asks before it registers, when the budget has devices of this app it could be
   * (ChooseDeviceError). False once the person chose to be a new device.
   */
  ask?: boolean;
  /** The claim this browser holds on device `deviceGUID` (adopt.ts): 0, or none, for the browser that registered it. */
  claim?: number;
  /** How far device `deviceGUID` had come when it last synced, as that exchange said; none if it wasn't kept. */
  reached?: Reached;
}

/**
 * One exchange with a budget folder as this browser's device: takes in what every device published,
 * lets `edit` change the replica, publishes that as one diff and keeps the device file's knowledge
 * honest. The first exchange registers the device under the first free letter, and takes the next one
 * if another device took that letter meanwhile. Safe to repeat after any interruption, as long as
 * `edit` gives what it creates the same ids each time. Rejects when the folder can't be reached, when it is
 * older than what this device already sent (`me.reached`), or when the budget has no device letter left.
 * `clock` dates the diff's publishTime.
 * With `digitIds`, a new device registers as 0..9 instead of one of YNAB 4's 26 letters (letters.ts pickNewDeviceId), and
 * never asks which device it is. With all ten held, it takes over the one of this app's digit devices idle longest, once
 * it has written nothing for RECLAIM_IDLE_MS (adopt.ts): a claim stops the browser that had it before that one writes again.
 * With `snapshot`, it then writes this device's Budget.yfull (snapshot.ts), which desktop will load from; it is skipped
 * whenever the file would not be the budget desktop loads. That write is best effort: `snapshot` in the result says what became of it.
 * With `cleanup` too, it then deletes the old diffs that file lets go (cleanUpDiffs), on the clock given, only once the
 * file is found already there; also best effort, and `cleanup` in the result says what it did.
 * Whenever the load could not start from this device's full file, the diffs of its archives that the full file it did
 * start from lacks are put back first (archive.ts restoreArchives), and the load runs again.
 */
export async function exchange<T>(
  io: SyncIO,
  budgetPath: string,
  me: Joining,
  edit: (replica: Editing, device: Device) => T | Promise<T>,
  clock: () => number,
  options: {
    snapshot?: boolean;
    cleanup?: { now: number };
    digitIds?: boolean;
    onProgress?: LoadOptions['onProgress'];
  } = {},
): Promise<Exchanged<T>> {
  const taken = new Set<string>();
  const newGUID = me.newDeviceGUID;
  const restored: string[] = [];
  let healed = false;
  let who = me;
  for (;;) {
    const state = await readFolder(io, budgetPath);
    // A registration cut off before the caller heard back left a device file under `newGUID`: that is this device.
    const byGUID = (guid: string | null) =>
      guid ? state.devices.find((d) => d.device.deviceGUID === guid)?.device : undefined;
    const mine = byGUID(who.deviceGUID) ?? byGUID(newGUID);
    const reached = who.reached?.dataFolder === dataFolderOf(state) ? parseStamp(who.reached.stamp) : null;
    // A data folder never loses a device, so one without this device is from before it registered. Unless another device
    // holds its letter: then the two registered at once, this one's file gave way, and it registers again.
    if (reached && !mine && !state.devices.some((d) => d.device.shortDeviceId === reached.device))
      throw new OlderFolderError(formatStamp(reached), null);
    // A device file desktop can't read still holds its letter.
    for (const d of state.devices) taken.add(d.device.shortDeviceId);
    for (const d of state.unreadableDevices) taken.add(d.file.slice(0, -'.ydevice'.length));
    // A device that has an id keeps it: desktop refuses an id whose GUID changes.
    const shortDeviceId = mine?.shortDeviceId ?? pickNewDeviceId(taken, !!options.digitIds);
    // The devices of this app a browser with no device here could be, which it asks about before registering.
    // With digits there is no such question: a new device costs none of YNAB 4's letters.
    const ours = !mine && who.ask && !options.digitIds ? adoptable(state.devices.map((d) => d.device)) : [];
    if (!shortDeviceId && options.digitIds) {
      const idle =
        'entries' in io
          ? await idlestDigitDevice(
              io as BrowseIO,
              state.dataPath,
              state.devices.map((d) => d.device),
              clock(),
            )
          : null;
      if (!idle)
        throw new Error(
          "All ten of Dollar Duty's device numbers in this budget belong to browsers that synced in the last 30 days. Your entries are saved here; sync again once one of them has been unused for 30 days.",
        );
      const claim = await nextClaim(io, state.dataPath, idle.deviceGUID, who.friendlyName, clock());
      // Another browser took it first; look again.
      if (claim !== null) who = { ...who, deviceGUID: idle.deviceGUID, claim, reached: undefined };
      continue;
    }
    if (!shortDeviceId) {
      if (ours.length) throw new ChooseDeviceError(ours);
      throw new Error(
        `This budget already has ${LETTER_LIMIT} devices, the most YNAB4 allows. Compact the budget in YNAB4 on your computer: it frees every letter, and each device registers again.`,
      );
    }
    const { replica, report } = await loadReplica(io, state, {
      device: shortDeviceId,
      mode: 'resilient',
      checkRewrite: !!options.snapshot,
      onProgress: options.onProgress,
    });
    // Numbers the load spent settling conflicts are in no file: they don't count as reached.
    const inFolder = replica.ownCounter() - replica.stampedByImport;
    const checkReached = (counter: number) => {
      if (reached && mine?.deviceGUID === who.deviceGUID && counter < reached.counter)
        throw new OlderFolderError(formatStamp(reached), formatStamp({ device: shortDeviceId, counter }));
    };
    // Before the archives write anything back. A device file that is not behind means the folder isn't old, only that
    // the load fell short, which the archives may mend.
    checkReached(Math.max(inFolder, get(parseVV(mine?.knowledge) ?? new Map(), shortDeviceId)));
    // This device's full file, missing or unreadable: the diffs its archives took out go back before anything else, and
    // the next full file is written anew, whatever knowledge the device file names.
    const ownFailed = report.attempts.some((a) => a.device === shortDeviceId);
    if (!healed && mine?.hasFullKnowledge && report.snapshotDevice !== shortDeviceId && 'readBytes' in io) {
      healed = true;
      const back = await restoreArchives(
        io as BrowseIO,
        state,
        mine.deviceGUID,
        parseVV(report.snapshotKnowledge) ?? new Map(),
      );
      if (back.length) {
        restored.push(...back);
        continue;
      }
    }
    const device: Device = {
      deviceGUID: mine?.deviceGUID ?? newGUID,
      shortDeviceId,
      friendlyName: mine?.friendlyName ?? who.friendlyName,
      fullFile: mine?.hasFullKnowledge && !ownFailed ? mine.knowledgeInFullBudgetFile : null,
    };
    assertWhole(state, report, replica, mine);
    checkReached(inFolder);
    // Before registering, never before the load: a budget that cannot be loaded says so, not this.
    if (ours.length) throw new ChooseDeviceError(ours);
    const lost = lostStamps(report, shortDeviceId);
    if (!mine && !(await register(io, state, replica, device))) continue;
    if (mine && (await topClaim(io, state.dataPath, mine.deviceGUID)) > (who.claim ?? 0))
      throw new ReplacedError(mine.shortDeviceId);
    const edited = await edit(replica, device);
    const result = await publish(io, state, replica, device, clock);
    if (!result && mine?.knowledge !== formatVV(replica.knowledge))
      await saveDeviceFile(io, state, device, replica, 'write');
    // Best effort, as a backup is: the changes are published by now, and a full file that fails costs none of them.
    const full = options.snapshot
      ? await saveSnapshot(
          io,
          state,
          replica,
          device,
          report,
          async () => (await topClaim(io, state.dataPath, device.deviceGUID)) <= (who.claim ?? 0),
        ).catch((e) => ({ device, outcome: { failed: String(e) } }))
      : null;
    const saved = full?.device ?? device;
    const cleanup =
      options.cleanup && full
        ? await cleanUp(io, state, saved, formatVV(replica.knowledge), options.cleanup.now, full.outcome)
        : null;
    const others = state.devices.map((d) => d.device).filter((d) => d.deviceGUID !== device.deviceGUID);
    const devices = letterUsage([...others, { ...saved, clientId: CLIENT_ID }], device.deviceGUID);
    return {
      device: saved,
      published: result?.file ?? null,
      entities: replica.entities,
      knowledge: formatVV(replica.knowledge),
      devices,
      edited,
      lost,
      reached: {
        dataFolder: dataFolderOf(state),
        stamp: formatStamp({ device: shortDeviceId, counter: replica.ownCounter() }),
      },
      claim: who.claim ?? 0,
      snapshot: full?.outcome ?? null,
      cleanup,
      restored,
    };
  }
}

/** Why an exchange published nothing: the folder, as loaded, is not the whole budget. Nothing was written. */
export class IncompleteFolderError extends Error {}

/**
 * The folder is an older copy than the one this device last synced with: `there` is this device's last change in it, or
 * null when it lacks the device. Publishing to it would use this device's version stamps a second time, for other
 * changes, and every device that has the first ones would skip the second as already known.
 */
export class OlderFolderError extends IncompleteFolderError {
  constructor(sent: string, there: string | null) {
    super(
      `The budget folder is older than what this device already sent (${sent}, the folder has ${there ?? 'nothing from this device'}). Nothing was sent. Let the folder finish syncing, then sync again; anything waiting on this device goes up then.`,
    );
  }
}

/** The name of the folder's data folder, as Budget.ymeta gives it. */
const dataFolderOf = (state: FolderState) => state.dataPath.split('/').filter(Boolean).pop() ?? '';

/**
 * The stamps of this device's changes that lost to a concurrent change, from an import's conflicts: for each entity,
 * only this device's latest stamp in them. Loading from this device's own full file, an entity's earlier version of
 * this device's is in the file and conflicts too, though this device's own later change had already replaced it.
 */
function lostStamps(report: LoadReport, device: string): { stamp: string; entityId: string }[] {
  const conflicts = report.import?.conflicts ?? [];
  const latest = new Map<string, number>();
  for (const c of conflicts) {
    for (const s of [c.local, c.incoming].map(parseStamp))
      if (s.device === device) latest.set(c.entityId, Math.max(latest.get(c.entityId) ?? 0, s.counter));
  }
  return conflicts.flatMap((c) => {
    const losing = c.kept ? c.incoming : c.local;
    const s = parseStamp(losing);
    return s.device === device && s.counter === latest.get(c.entityId) ? [{ stamp: losing, entityId: c.entityId }] : [];
  });
}

/**
 * Publishing from a load that is missing part of the budget reuses this device's version stamps or writes over
 * changes it can't see; desktop skips a reused diff as already known. So an exchange publishes only from a load
 * that took in every diff in the folder, saw every device, and reaches at least as far as this device's own file
 * says it already had.
 */
function assertWhole(state: FolderState, report: LoadReport, replica: Replica, mine: DeviceFile | undefined) {
  const waiting = [
    ...state.unreadableDevices.map((d) => d.file),
    ...report.unreadableDiffs.map((d) => d.file),
    ...report.cantImport,
  ];
  if (waiting.length) {
    throw new IncompleteFolderError(
      `The budget folder is still syncing from another device (${waiting.length === 1 ? waiting[0] : `${waiting.length} files`}). Your entries are saved on this device; the next sync tries again.`,
    );
  }
  const had = mine && Knowledge.parse(mine.knowledge);
  if (
    had &&
    !Knowledge.of(replica.knowledge).covers(Knowledge.of(new Map([[mine.shortDeviceId, had.get(mine.shortDeviceId)]])))
  ) {
    throw new IncompleteFolderError(
      `The budget folder holds less than this device has already seen (${mine.shortDeviceId}-${had.get(mine.shortDeviceId)}, the folder has ${mine.shortDeviceId}-${replica.knowledge.get(mine.shortDeviceId) ?? 0}). Nothing was sent; your entries are saved on this device. Open the budget in YNAB4 on your computer and let it sync, then sync again.`,
    );
  }
}

/** Writes this device's file; false when another device took the letter since the folder was read. */
async function register(io: SyncIO, state: FolderState, replica: Replica, device: Device): Promise<boolean> {
  try {
    await saveDeviceFile(io, state, device, replica, 'create');
    return true;
  } catch (e) {
    const now = await readFolder(io, state.budgetPath);
    const holder = now.devices.find((d) => d.device.shortDeviceId === device.shortDeviceId)?.device;
    if (holder && holder.deviceGUID !== device.deviceGUID) return false;
    throw e;
  }
}

/** The clean-up, on storage that can delete and list file times; a failure part-way leaves what it deleted, each judged on its own. */
async function cleanUp(
  io: SyncIO,
  state: Parameters<typeof cleanUpDiffs>[1],
  me: Device,
  knowledge: string,
  now: number,
  after: SnapshotOutcome,
): Promise<CleanupOutcome> {
  const store = io as Partial<CleanupIO>;
  if (!store.entries || !store.remove || !store.readBytes || !store.createBytes)
    return { skipped: 'this storage cannot keep an archive or delete files' };
  return cleanUpDiffs(io as CleanupIO, state, me, knowledge, now, after).catch((e) => ({ skipped: `failed: ${e}` }));
}
