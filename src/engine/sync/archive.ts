// The old diffs a clean-up takes out of the folder, kept as one zip in this device's own folder. A clean-up
// deletes a diff only once a zip holding it byte for byte is in the folder and reads back; a load that has to start
// from a full file older than a zip's diffs puts them back (restoreArchives), so losing Dollar Duty's full file loses
// nothing. Desktop never reads the zip: it reads only .ydiff and .yfull files from a device's folder.
// A person can unzip one into the data
// folder by hand: each entry is "<device folder>/<diff file>".

import type { BrowseIO } from './io';
import { join } from './io';
import type { FolderState } from './folder-state';
import { parseDiffFileName } from './formats';
import { readZip, writeZip } from './zip';
import { dominates, formatVV, join as joinVV, parseVV, type VV } from './vv';

/** OldDiffs_<time>_<knowledge>.zip: the knowledge is the join of every diff's end inside, so it decides without a read. */
const ARCHIVE_NAME = /^OldDiffs_(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})_([A-Za-z0-9,-]+)\.zip$/;

export interface Archive {
  file: string;
  path: string;
  /** Every diff inside ends within this. */
  upTo: VV;
}

export function archiveName(at: Date, upTo: VV): string {
  return `OldDiffs_${at.toISOString().slice(0, 19).replace(/:/g, '-')}_${formatVV(upTo)}.zip`;
}

export function parseArchiveName(file: string): { time: string; upTo: VV } | null {
  const m = ARCHIVE_NAME.exec(file);
  const upTo = m && parseVV(m[2]);
  return m && upTo ? { time: m[1], upTo } : null;
}

/** This device's archives in the data folder, oldest first. */
export async function listArchives(io: BrowseIO, dataPath: string, deviceGUID: string): Promise<Archive[]> {
  const folder = join(dataPath, deviceGUID);
  return (await io.list(folder))
    .flatMap((file) => {
      const name = parseArchiveName(file);
      return name ? [{ file, path: join(folder, file), upTo: name.upTo, time: name.time }] : [];
    })
    .sort((a, b) => a.time.localeCompare(b.time))
    .map(({ time: _, ...a }) => a);
}

/**
 * Writes `diffs` (each a path in a device's folder of this data folder, and its text as read) into a new archive in
 * this device's folder, then reads it back: every diff must be in it, byte for byte, or this throws and the caller
 * deletes nothing. Returns the archive's path.
 */
export async function writeArchive(
  io: BrowseIO,
  dataPath: string,
  deviceGUID: string,
  diffs: { path: string; text: string }[],
  at: Date,
): Promise<string> {
  const enc = new TextEncoder();
  let upTo: VV = new Map();
  const entries = diffs.map(({ path, text }) => {
    const name = entryName(dataPath, path);
    const diff = parseDiffFileName(name.slice(name.indexOf('/') + 1));
    // biome-ignore lint/style/noNonNullAssertion: entryName only passes a diff's name
    upTo = joinVV(upTo, diff!.end);
    return { name, data: enc.encode(text), modified: at };
  });
  const path = join(dataPath, deviceGUID, archiveName(at, upTo));
  await io.createBytes(path, await writeZip(entries));
  const back = new Map(
    (await readZip(await io.readBytes(path))).map((e) => [e.name, new TextDecoder().decode(e.data)]),
  );
  for (const { path: diffPath, text } of diffs) {
    if (back.get(entryName(dataPath, diffPath)) !== text)
      throw new Error(`The archive read back does not hold ${diffPath} as it was.`);
  }
  if (back.size !== diffs.length) throw new Error('The archive read back holds other files.');
  return path;
}

/** "<device folder>/<diff file>" for a diff directly in a device's folder of `dataPath`; anything else throws. */
function entryName(dataPath: string, path: string): string {
  const prefix = `${dataPath.replace(/\/+$/, '')}/`;
  const rest = path.startsWith(prefix) ? path.slice(prefix.length) : '';
  const parts = rest.split('/');
  if (parts.length !== 2 || !parts[0] || parts[0] === 'devices' || !parseDiffFileName(parts[1]))
    throw new Error(`Not a diff in a device's folder: ${path}`);
  return rest;
}

/**
 * Puts back the diffs of every archive of this device's that a load starting from a full file at `start` would need
 * (one whose diffs `start` does not cover), each into its device's folder, created only where it is missing. An entry
 * that is not a diff in a registered device's folder is left out. Returns the paths it created.
 */
export async function restoreArchives(
  io: BrowseIO,
  state: FolderState,
  deviceGUID: string,
  start: VV,
): Promise<string[]> {
  const registered = new Set(state.devices.map((d) => d.device.deviceGUID));
  const restored: string[] = [];
  for (const archive of await listArchives(io, state.dataPath, deviceGUID)) {
    if (dominates(start, archive.upTo)) continue;
    const present = new Map<string, Set<string>>();
    for (const entry of await readZip(await io.readBytes(archive.path))) {
      const [folder, file, ...more] = entry.name.split('/');
      if (more.length || !folder || !file || !registered.has(folder) || !parseDiffFileName(file)) continue;
      if (!present.has(folder)) present.set(folder, new Set(await io.list(join(state.dataPath, folder))));
      if (present.get(folder)?.has(file)) continue;
      const path = join(state.dataPath, folder, file);
      await io.create(path, new TextDecoder().decode(entry.data));
      present.get(folder)?.add(file);
      restored.push(path);
    }
  }
  return restored;
}
