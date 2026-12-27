// This device's own Budget.yfull, written as it syncs, and the old diffs it then archives and lets go. Off unless the host
// asks: desktop loads a budget from whichever device's full file knows the most, so once this writes one, YNAB 4 opens from Dollar Duty's file.

import type { BrowseIO, SyncIO } from './io';
import { listArchives, writeArchive } from './archive';
import { join } from './io';
import type { FolderState } from './folder-state';
import { type DiffRef, listDiffs, readFolder, snapshotCandidates } from './folder-state';
import { parseDiffFileName } from './formats';
import type { LoadReport } from './load';
import { compareDataVersions, CURRENT_DATA_VERSION, type Entity, parseFull, serializeFull } from './model';
import { compareEntities } from './full-compare';
import type { PlanInput } from './replica';
import type { Replica } from './replica';
import { type Device, saveDeviceFile } from './publish';
import { dominates, dominatesStamp, formatVV, meet, parseStamp, parseVV, type VV } from './vv';

/** How often desktop writes its full file while a budget is open. */
export const SNAPSHOT_EVERY_MS = 10 * 60 * 1000;

/** What became of a full file: written, already there at this knowledge, left unwritten for a reason, or failed. */
export type SnapshotOutcome = 'written' | 'same' | { skipped: string } | { failed: string };

/** What the load says of the full file the replica started from (LoadReport). */
export type SnapshotSource = Pick<
  LoadReport,
  'snapshotRootKeys' | 'snapshotDataVersion' | 'snapshotRewrite' | 'import'
>;

/** Why this replica must not be written as a full file, if it must not. */
function whyNot(replica: Replica, source: SnapshotSource): string | null {
  // A root list this code does not model is entities diffs may have changed since: neither dropped nor copied.
  if (source.snapshotRootKeys.length)
    return `the budget's full file has parts Dollar Duty does not know (${source.snapshotRootKeys.join(', ')})`;
  // The file is stamped with the current data version; desktop migrates an older budget itself, on load.
  // This budget's own full file, read and written again, must be the file it was: else what this code writes is not
  // what desktop writes for this budget, whatever it does for the ones it was judged on.
  if (!source.snapshotRewrite) return 'the full file the budget was loaded from was not checked';
  if (source.snapshotRewrite.length)
    return `the budget's full file, written again, would differ (${source.snapshotRewrite.slice(0, 3).join(', ')})`;
  // Concurrent changes merged since that file: desktop would take this merge as it is, rather than make its own.
  const conflicts = source.import?.conflicts.length ?? 0;
  if (conflicts)
    return `${conflicts} concurrent change${conflicts === 1 ? '' : 's'} merged since the budget's full file`;
  if (compareDataVersions(source.snapshotDataVersion, CURRENT_DATA_VERSION) !== 0)
    return `the budget's data version is ${source.snapshotDataVersion ?? 'unknown'}, not ${CURRENT_DATA_VERSION}`;
  if (
    replica.highestDataVersionImported &&
    compareDataVersions(replica.highestDataVersionImported, CURRENT_DATA_VERSION) > 0
  )
    return `a device published data version ${replica.highestDataVersionImported}`;
  // Desktop takes the file's knowledge at its word: a version the knowledge does not cover would be a change it skips.
  const stray = strayVersion(replica.entities.values(), replica.knowledge);
  if (stray) return `${stray} is newer than the knowledge the file would claim`;
  return null;
}

function strayVersion(entities: Iterable<Entity>, knowledge: VV): string | null {
  for (const e of entities) {
    if (
      typeof e.entityVersion === 'string' &&
      e.entityVersion &&
      !dominatesStamp(knowledge, parseStamp(e.entityVersion))
    )
      return `${e.entityId} (${e.entityVersion})`;
    for (const v of Object.values(e)) {
      if (!Array.isArray(v)) continue;
      const stray = strayVersion(
        v.filter((x): x is Entity => !!x && typeof x === 'object' && 'entityId' in x),
        knowledge,
      );
      if (stray) return stray;
    }
  }
  return null;
}

/**
 * Writes the replica as this device's Budget.yfull, then the device file that names it (knowledgeInFullBudgetFile,
 * hasFullKnowledge), in that order, as desktop does: a device file never names a full file that is not
 * there yet. Only with nothing left to publish, so the file holds no change the folder's diffs don't; and only a budget
 * this code holds whole (`whyNot`), whose file reads back as the replica, and while this browser still holds the device
 * (`stillMine`). The file is read back from storage before the device file names it. Returns the device as it now
 * stands, unchanged unless the outcome is 'written'.
 */
export async function saveSnapshot(
  io: SyncIO,
  state: FolderState,
  replica: Replica,
  me: Device,
  source: SnapshotSource,
  stillMine?: () => Promise<boolean>,
): Promise<{ device: Device; outcome: SnapshotOutcome }> {
  if (replica.changed.size) throw new Error('A full file is written only once every change has been published.');
  const knowledge = formatVV(replica.knowledge);
  if (me.fullFile === knowledge) return { device: me, outcome: 'same' };
  const reason = whyNot(replica, source);
  if (reason) return { device: me, outcome: { skipped: reason } };
  const path = join(state.dataPath, me.deviceGUID, 'Budget.yfull');
  const text = serializeFull(replica.entities, knowledge, {}, replica.childless);
  // Read as desktop reads it, the file must be this replica: nothing lost, added or changed, at the same knowledge.
  const back = parseFull(text);
  const differing = compareEntities(back.entities, replica.entities);
  if (differing.length)
    return {
      device: me,
      outcome: {
        skipped: `the full file, read back, would differ from the budget (${differing.slice(0, 3).join(', ')})`,
      },
    };
  if (back.knowledge !== knowledge || back.dataVersion !== CURRENT_DATA_VERSION)
    return { device: me, outcome: { skipped: 'the full file, read back, would claim other knowledge' } };
  // Another browser that took this device since the sync began writes its own: two must not write one file.
  if (stillMine && !(await stillMine()))
    return { device: me, outcome: { skipped: 'another browser now syncs as this device' } };
  await io.write(path, text);
  if ((await io.read(path)) !== text)
    return { device: me, outcome: { failed: 'The full file read back differs from the one written.' } };
  const saved: Device = { ...me, fullFile: knowledge };
  await saveDeviceFile(io, state, saved, replica, 'write');
  return { device: saved, outcome: 'written' };
}

/** Desktop's thresholds for letting old diffs go */
export const CLEANUP = {
  /** Fewer diffs than this, and none are deleted. */
  minDiffs: 500,
  /** A device file older than this no longer holds diffs back. */
  recentDeviceDays: 180,
  /** A diff younger than this is kept. */
  oldDiffDays: 90,
  /** Dollar Duty's own: the most diffs one clean-up archives, so a sync reads at most this many; the rest wait a day. */
  perRun: 200,
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * The old diffs desktop would delete: with at least 500 in the folder, the
 * ones every recently seen device already has (and this device has) and older than 90 days. Two rules more than
 * desktop's: a diff is deleted only when this device's own full file covers it, and every full file desktop would try
 * before it (snapshotCandidates' order) covers it too, so whichever of them a device loads from never needs it.
 * `modified` is each file's time in the storage (device files under `devices/`, diffs by path); a file without one is
 * a recent device, and a diff that is kept.
 */
export function diffsToDelete(
  state: FolderState,
  diffs: PlanInput<DiffRef>[],
  modified: ReadonlyMap<string, string>,
  me: Device,
  myKnowledge: string,
  now: number,
): string[] {
  if (diffs.length < CLEANUP.minDiffs) return [];
  const full = parseVV(me.fullFile);
  if (!full) return [];
  const ranked = snapshotCandidates(state.devices.map((d) => d.device));
  const mine = ranked.findIndex((d) => d.deviceGUID === me.deviceGUID && d.knowledgeInFullBudgetFile === me.fullFile);
  if (mine < 0) return [];
  // A malformed knowledge in a file ranked ahead keeps everything.
  const parsed = ranked.slice(0, mine).map((d) => parseVV(d.knowledgeInFullBudgetFile));
  const ahead = parsed.filter((k) => k !== null);
  if (ahead.length !== parsed.length) return [];
  const recentSince = now - CLEANUP.recentDeviceDays * DAY;
  let lowest: ReadonlyMap<string, number> = parseVV(myKnowledge) ?? new Map();
  for (const { file, device } of state.devices) {
    const at = modified.get(join(state.dataPath, 'devices', file));
    const recent = !at || Date.parse(at) > recentSince;
    const known = parseVV(device.knowledge);
    if (recent && known) lowest = meet(lowest, known);
  }
  const oldBefore = now - CLEANUP.oldDiffDays * DAY;
  return diffs
    .filter(({ name, ref }) => {
      const at = modified.get(ref.path);
      return (
        at !== undefined &&
        Date.parse(at) < oldBefore &&
        dominates(lowest, name.end) &&
        dominates(full, name.end) &&
        ahead.every((k) => dominates(k, name.end))
      );
    })
    .map(({ ref }) => ref.path);
}

/** What a clean-up did: the diffs it archived and deleted (none below the thresholds), the archive they went into, and the old archives it let go; or why it did nothing. */
export type CleanupOutcome = { deleted: string[]; archive: string | null; purged: string[] } | { skipped: string };

/** Storage that can list files with their times, write and read bytes, and delete files. */
export type CleanupIO = BrowseIO;

/**
 * Archives, then deletes, what `diffsToDelete` picks (at most CLEANUP.perRun a run), as desktop deletes them once it has
 * loaded a budget; then lets go of the older archives two full files now cover (`purgeable`). Only in a sync that found
 * this device's full file already there (`after` is 'same': it outlived the sync that wrote it). The folder is read
 * again first: the device file must still name that file, and the file must be there and read as that knowledge, or
 * nothing is touched. No diff is deleted before an archive holding it is in the folder and reads back (archive.ts).
 */
export async function cleanUpDiffs(
  io: CleanupIO,
  state: FolderState,
  me: Device,
  myKnowledge: string,
  now: number,
  after: SnapshotOutcome,
): Promise<CleanupOutcome> {
  if (after !== 'same') return { skipped: 'this device’s full file was not found already there in this sync' };
  if (!me.fullFile) return { skipped: 'this device has no full file' };
  const fresh = await readFolder(io, state.budgetPath);
  if (fresh.dataPath !== state.dataPath) return { skipped: 'the budget moved to another data folder' };
  const named = fresh.devices.find((d) => d.device.deviceGUID === me.deviceGUID)?.device;
  if (!named?.hasFullKnowledge || named.knowledgeInFullBudgetFile !== me.fullFile)
    return { skipped: 'the device file does not name this device’s full file' };
  if (!(await io.list(join(fresh.dataPath, me.deviceGUID))).includes('Budget.yfull'))
    return { skipped: 'this device’s full file is not in the folder' };
  if (!(await readsAs(io, join(fresh.dataPath, me.deviceGUID, 'Budget.yfull'), me.fullFile)))
    return { skipped: 'this device’s full file does not read as the knowledge its device file names' };
  const purged = await purge(io, fresh, me);
  const diffs = await listDiffs(io, fresh);
  if (diffs.length < CLEANUP.minDiffs) return { deleted: [], archive: null, purged };
  const modified = new Map<string, string>();
  const folders = [
    join(fresh.dataPath, 'devices'),
    ...fresh.devices.map((d) => join(fresh.dataPath, d.device.deviceGUID)),
  ];
  for (const folder of folders) {
    for (const e of await io.entries(folder)) if (e.modified) modified.set(join(folder, e.name), e.modified);
  }
  const doomed = diffsToDelete(fresh, diffs, modified, me, myKnowledge, now).slice(0, CLEANUP.perRun);
  if (!doomed.length) return { deleted: [], archive: null, purged };
  // Only diff files in a registered device's folder of this data folder: anything else stops it before one is deleted.
  const allowed = new Set(fresh.devices.map((d) => join(fresh.dataPath, d.device.deviceGUID)));
  for (const path of doomed) {
    const slash = path.lastIndexOf('/');
    if (!allowed.has(path.slice(0, slash)) || !parseDiffFileName(path.slice(slash + 1)))
      throw new Error(`Clean-up picked a file that is not a diff: ${path}`);
  }
  const texts: { path: string; text: string }[] = [];
  for (const path of doomed) texts.push({ path, text: await io.read(path) });
  const archive = await writeArchive(io, fresh.dataPath, me.deviceGUID, texts, new Date(now));
  for (const path of doomed) await io.remove(path);
  return { deleted: doomed, archive, purged };
}

/** Whether the full file at `path` parses and holds `knowledge`. */
async function readsAs(io: CleanupIO, path: string, knowledge: string): Promise<boolean> {
  try {
    return parseFull(await io.read(path)).knowledge === knowledge;
  } catch {
    return false;
  }
}

/**
 * Deletes this device's archives, other than the newest, that two full files now cover: this device's own (which the
 * caller checked is there and reads) and another device's that its device file names, that is in the folder and that
 * reads as that knowledge. Whichever of the two a load starts from, it needs none of the archive's diffs.
 */
async function purge(io: CleanupIO, state: FolderState, me: Device): Promise<string[]> {
  const mine = parseVV(me.fullFile);
  if (!mine) return [];
  const old = (await listArchives(io, state.dataPath, me.deviceGUID))
    .slice(0, -1)
    .filter((a) => dominates(mine, a.upTo));
  if (!old.length) return [];
  const others: VV[] = [];
  for (const { device } of state.devices) {
    const k = device.hasFullKnowledge ? parseVV(device.knowledgeInFullBudgetFile) : null;
    if (device.deviceGUID === me.deviceGUID || !k || !old.some((a) => dominates(k, a.upTo))) continue;
    // biome-ignore lint/style/noNonNullAssertion: k parsed from it
    if (await readsAs(io, join(state.dataPath, device.deviceGUID, 'Budget.yfull'), device.knowledgeInFullBudgetFile!))
      others.push(k);
  }
  const purged: string[] = [];
  for (const a of old) {
    if (!others.some((k) => dominates(k, a.upTo))) continue;
    await io.remove(a.path);
    purged.push(a.path);
  }
  return purged;
}
