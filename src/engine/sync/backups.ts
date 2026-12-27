// Desktop's backups of a budget: after it saves, each desktop
// zips its full budget file into Backup_<UTC time>_<letter>_<GUID>.y4backup in the budget folder, first deleting older
// backups by a schedule. File → Load Another Version lists them and restores one (restore.ts).
import { join, type BrowseIO } from './io';
import { parseFull, serializeFull, type Entity } from './model';
import { readSnapshot, type Read } from './open-folder';
import { readZip, writeZip } from './zip';

const PREFIX = 'Backup_';
const EXTENSION = '.y4backup';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A backup in the budget folder, as its name describes it. */
export interface Backup {
  /** The file's name in the budget folder. */
  file: string;
  /** When it was made. */
  time: Date;
  /** The device that made it: its letter and GUID. */
  letter: string;
  deviceGUID: string;
}

/** The UTC time to the second, colons as dashes. */
const sortableTime = (at: Date) => at.toISOString().slice(0, 19).replaceAll(':', '-');

export function backupName(at: Date, letter: string, deviceGUID: string): string {
  return `${PREFIX}${sortableTime(at)}_${letter}_${deviceGUID}${EXTENSION}`;
}

/** A backup's name read back; null for anything desktop would not list (it skips a name it can't read). */
export function parseBackupName(file: string): Backup | null {
  if (!file.toLowerCase().endsWith(EXTENSION) || !file.toLowerCase().startsWith(PREFIX.toLowerCase())) return null;
  const parts = file.slice(PREFIX.length, -EXTENSION.length).split('_');
  if (parts.length !== 3) return null;
  const [date, time] = parts[0].split('T');
  if (!date || !time) return null;
  const at = new Date(`${date}T${time.replaceAll('-', ':')}Z`);
  return Number.isNaN(at.getTime()) ? null : { file, time: at, letter: parts[1], deviceGUID: parts[2] };
}

/** The budget folder's backups, newest first. */
export async function listBackups(io: BrowseIO, budgetPath: string): Promise<Backup[]> {
  const found = (await io.list(budgetPath)).flatMap((name) => parseBackupName(name) ?? []);
  return found.sort((a, b) => b.time.getTime() - a.time.getTime());
}

/** Within a week one an hour, within a month one a day, then one each 15 days. */
const RANGES = [
  { days: 7, apart: HOUR },
  { days: 30, apart: DAY },
  { days: Number.MAX_SAFE_INTEGER, apart: 15 * DAY },
];

/**
 * Past the 10 newest, in each range, a backup whose newer and older
 * neighbours are both closer than the range allows goes. `backups` newest first.
 */
export function backupsToDelete(backups: Backup[], now: Date, keep = 10): Backup[] {
  if (backups.length <= keep) return [];
  let rest = backups.slice(keep);
  const out: Backup[] = [];
  for (const range of RANGES) {
    // getSnapshotsUntilOlderThanNumDays: whole days, as desktop's int division counts them.
    const end = rest.findIndex((b) => Math.trunc((now.getTime() - b.time.getTime()) / DAY) >= range.days);
    const inRange = end < 0 ? rest : rest.slice(0, end);
    rest = rest.slice(inRange.length);
    for (let current = 0; current < inRange.length - 2; current++) {
      const next = current + 1;
      while (next < inRange.length - 1) {
        const older = inRange[next];
        const oldest = inRange[next + 1];
        if (
          Math.abs(older.time.getTime() - inRange[current].time.getTime()) >= range.apart ||
          Math.abs(oldest.time.getTime() - older.time.getTime()) >= range.apart
        )
          break;
        inRange.splice(next, 1);
        out.push(older);
      }
    }
  }
  return out;
}

/**
 * createSnapshot for this device: older backups deleted by the schedule first, then `entities` at `knowledge` zipped as
 * "<knowledge>.ynab4" into a new backup. A backup another device holds open is no reason to fail: deleting is best effort,
 * as desktop's is. Returns the new backup's name.
 */
export async function makeBackup(
  io: BrowseIO,
  budgetPath: string,
  me: { shortDeviceId: string; deviceGUID: string },
  entities: ReadonlyMap<string, Entity>,
  knowledge: string,
  now: Date,
): Promise<string> {
  for (const old of backupsToDelete(await listBackups(io, budgetPath), now)) {
    try {
      await io.remove(join(budgetPath, old.file));
    } catch {
      // tryDeleteFile: left for the next backup to try again
    }
  }
  const name = backupName(now, me.shortDeviceId, me.deviceGUID);
  const zip = await writeZip([
    { name: `${knowledge}.ynab4`, data: new TextEncoder().encode(serializeFull(entities, knowledge)), modified: now },
  ]);
  await io.createBytes(join(budgetPath, name), zip);
  return name;
}

/** What a backup holds, as restoreFromBackup reads it: its budget file, and the settings file if the device kept one. */
export interface BackupContents extends Read {
  /** The budget file's text, "<knowledge>.ynab4" inside the zip. */
  text: string;
  /** The knowledge the file's name gives. */
  knowledgeText: string;
  settings: Uint8Array | null;
}

export async function readBackup(io: BrowseIO, budgetPath: string, backup: Backup): Promise<BackupContents> {
  const entries = await readZip(await io.readBytes(join(budgetPath, backup.file)));
  const budget = entries.find((e) => e.name.endsWith('.ynab4'));
  if (!budget) throw new Error(`There is no budget file inside ${backup.file}.`);
  const text = new TextDecoder().decode(budget.data);
  // Read now, so a damaged backup is found before anything is written.
  parseFull(text);
  return {
    ...readSnapshot(text),
    text,
    knowledgeText: budget.name.slice(0, -'.ynab4'.length),
    settings: entries.find((e) => e.name === 'budgetSettings.ybsettings')?.data ?? null,
  };
}
