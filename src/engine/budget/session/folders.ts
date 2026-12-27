// What is done to a budget's folder as a whole, each under the sync lock: another version loaded, a device adopted, a backup
// or an export written, the folder renamed or deleted. What this phone keeps of the budget goes along in the same turn.
import {
  adoptDevice,
  type Backup,
  budgetNameProblem,
  join,
  listBackups,
  makeBackup,
  renameBudget,
  restoreBackup,
} from '../../sync';
import { readFolder } from '../../sync/folder-state';
import type { Desk } from './desk';
import type { ExportFile } from '../reports';
import { emptyLog } from '../changes';
import type { createSyncTimer } from './sync-timer';
import { waitingIn } from '../view';

export type Folders = ReturnType<typeof createFolders>;

export function createFolders(desk: Desk, syncTimer: ReturnType<typeof createSyncTimer>) {
  const { env, storage, statuses, synced, emit, read, write } = desk;

  /**
   * Desktop's Load Another Version: the first of `backups` that can be read becomes the budget, in a new data folder this
   * phone registers in as A. A backup that can't be read is passed over before anything is written (readBackup); with
   * none left, the last one's error is thrown. Refused while changes wait to go up, which the restored budget would not
   * have. The phone's history goes with the version it was made in, as desktop's undo does when it opens another version.
   */
  async function restore(at: string, backups: Backup[]): Promise<Backup | null> {
    if (!at || !backups.length) return null;
    if (waitingIn(read(at).log) > 0)
      throw new Error('Changes on this phone have not reached Dropbox yet. Sync them before loading another version.');
    desk.needsConnection('Loading another version');
    const restored = await env.exclusive(async () => {
      const deviceGUID = storage.devices.deviceGUID(at) ?? storage.devices.joining(at);
      let failure: unknown;
      for (const backup of backups) {
        try {
          await restoreBackup(
            env.folder,
            at,
            backup,
            { deviceGUID, friendlyName: storage.choices.get().deviceName },
            desk.hex,
          );
        } catch (e) {
          failure = e;
          continue;
        }
        storage.devices.remember(at, { deviceGUID, shortDeviceId: 'A' });
        write(at, { ...read(at), log: emptyLog(), told: [], toldLosses: [] });
        return backup;
      }
      throw failure;
    });
    emit(at);
    await syncTimer.now(at);
    return restored;
  }

  /** This browser becomes `guid`, one of this app's devices in the budget, so it spends no new letter (sync/adopt.ts). */
  async function adopt(at: string, guid: string): Promise<void> {
    if (!at) return;
    desk.needsConnection('Choosing a device');
    await env.exclusive(async () => {
      storage.devices.adopt(
        at,
        await adoptDevice(env.folder, at, guid, { friendlyName: storage.choices.get().deviceName }, env.clock),
      );
    });
    await syncTimer.now(at);
  }

  /** Into "Exports" in the folder that holds the budget's own folder, replacing a file of the same name. */
  async function saveExports(at: string, files: ExportFile[]): Promise<string> {
    if (!env.network.online()) throw new Error('Saving to Dropbox needs a connection.');
    const folder = join(at.slice(0, at.lastIndexOf('/')) || '/', 'Exports');
    for (const f of files) await env.folder.write(join(folder, f.name), f.text);
    return folder;
  }

  /** As desktop backs a budget up, of the budget as last synced. */
  async function backupNow(folder: string): Promise<{ file: string; folder: string }> {
    if (!folder) throw new Error('No budget is open.');
    const loaded = synced.entities(folder);
    if (!loaded) throw new Error('The budget has not been read yet.');
    const deviceGUID = storage.devices.deviceGUID(folder);
    const shortDeviceId = storage.devices.shortDeviceId(folder);
    if (!deviceGUID || !shortDeviceId) throw new Error('This device has not synced the budget yet.');
    return env.exclusive(async () => {
      const now = new Date(env.clock());
      // Several writes in a row need one backup, not one each: a backup of ours from the last minute already holds
      // this budget as last synced. This also keeps two backups from wanting the same one-second name.
      const recent = (await listBackups(env.folder, folder)).find(
        (b) => b.deviceGUID === deviceGUID && now.getTime() - b.time.getTime() < 60_000,
      );
      if (recent) return { file: recent.file, folder };
      const state = await readFolder(env.folder, folder);
      const mine = state.devices.find((d) => d.device.deviceGUID === deviceGUID)?.device;
      if (!mine?.knowledge) throw new Error('This device’s file could not be read, so no backup was made.');
      // Desktop's own schedule decides which older backups go (makeBackup), so every device's backups thin out
      // the way YNAB 4's do and none is lost to a run of writes.
      const file = await makeBackup(
        env.folder,
        folder,
        { shortDeviceId: mine.shortDeviceId, deviceGUID: mine.deviceGUID },
        loaded,
        mine.knowledge,
        now,
      );
      return { file, folder };
    });
  }

  /**
   * Under the sync lock, so no sync of this tab or another is writing to the folder as it moves; what this phone keeps of
   * the budget moves in the same turn. A sync of the old path that runs after finds neither its record nor its folder,
   * and writes nothing (upload.ts, send.ts backUp).
   */
  async function rename(at: string, name: string): Promise<string> {
    const problem = budgetNameProblem(name);
    if (problem) throw new Error(problem);
    desk.needsConnection('Renaming a budget');
    const to = await env.exclusive(async () => {
      const moved = await renameBudget(env.folder, at, name);
      if (moved !== at) storage.moveBudget(at, moved);
      return moved;
    });
    if (to === at) return at;
    statuses.delete(at);
    synced.move(at, to);
    const kept = await env.snapshot.load(at).catch(() => null);
    if (kept) await env.snapshot.save(to, kept).catch(() => undefined);
    return to;
  }

  /** Under the sync lock, as `rename`. */
  async function remove(at: string): Promise<void> {
    desk.needsConnection('Deleting a budget');
    await env.exclusive(async () => {
      await env.folder.removeFolder(at);
      storage.dropBudget(at);
    });
    statuses.delete(at);
    synced.drop(at);
  }

  return { restore, adopt, saveExports, backupNow, rename, remove };
}
