// A budget folder on this computer's disk: the second storage, for a folder the person already syncs with Syncthing, iCloud
// Drive or the Dropbox desktop client, and for the command line with none of them. It keeps the promises of
// src/engine/sync/io.ts (test/support/storage-contract.ts) with what the file system itself guarantees: a file is replaced by
// renaming a finished one over it, and `create` links a finished one to its name, which fails when the name is taken. Two
// devices can never both create the same file on this one machine. A sync tool that copies the folder to another machine can
// still keep both as a conflicted copy, exactly as it can for YNAB 4 desktop (docs/storage.md).
import { randomUUID } from 'node:crypto';
import type { Dirent, Stats } from 'node:fs';
import { link, mkdir, open, readdir, readFile, rename, rm, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { type BrowseIO, type FolderEntry, StoreFailure } from '../../engine/sync/io';

/** What a temp file is called: hidden from a person and from YNAB 4, and never parseable as a budget file. */
const TEMP_SUFFIX = '.dollar-duty-tmp';

/** The errors a file system gives when it has no hard links (a network drive, a FAT disk, some Windows shares). */
const NO_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);

const codeOf = (e: unknown) => (e as NodeJS.ErrnoException | undefined)?.code ?? '';

/** A temp file in `folder`: unique to this write, this process, and the moment. `list` and `entries` leave it out. */
const tempIn = (folder: string) => join(folder, `.${process.pid}-${randomUUID()}${TEMP_SUFFIX}`);

const isTemp = (name: string) => name.endsWith(TEMP_SUFFIX);

/**
 * A budget folder at `root` on disk. A port path is a path inside it: `/YNAB/Budget~1234.ynab4` is
 * `<root>/YNAB/Budget~1234.ynab4`. A path that would end up outside `root` (`..`, however it is built) is refused, never
 * written. A symbolic link that points out of `root` is followed as the system follows it; nothing checks for those yet.
 */
export function localFolder(root: string): BrowseIO {
  const base = resolve(root);
  const inside = base.endsWith(sep) ? base : base + sep;
  const at = (path: string): string => {
    const full = resolve(base, path.replace(/^\/+/, ''));
    if (full !== base && !full.startsWith(inside)) throw new Error(`${path} is outside the budget folder (${base})`);
    return full;
  };
  return {
    async list(path) {
      try {
        return (await readEntries(at(path))).map((e) => e.name);
      } catch (e) {
        throw failure(e, path);
      }
    },

    async entries(path) {
      try {
        return await readEntries(at(path));
      } catch (e) {
        throw failure(e, path);
      }
    },

    async read(path) {
      try {
        return await readFile(at(path), 'utf8');
      } catch (e) {
        throw failure(e, path);
      }
    },

    async write(path, content) {
      try {
        await writeWhole(at(path), content);
      } catch (e) {
        throw failure(e, path);
      }
    },

    async create(path, content) {
      try {
        await createOnly(at(path), content);
      } catch (e) {
        throw failure(e, path);
      }
    },

    async readBytes(path) {
      try {
        return new Uint8Array(await readFile(at(path)));
      } catch (e) {
        throw failure(e, path);
      }
    },

    async createBytes(path, content) {
      try {
        await createOnly(at(path), content);
      } catch (e) {
        throw failure(e, path);
      }
    },

    async remove(path) {
      try {
        // A file already gone is no error (io.ts), which is what `force` means here.
        await rm(at(path), { force: true });
      } catch (e) {
        throw failure(e, path);
      }
    },

    /** Refused when `to` is taken; a change of case alone is the same folder on a disk that ignores case. */
    async moveFolder(from, to) {
      try {
        const taken =
          from.toLowerCase() !== to.toLowerCase() &&
          (await stat(at(to)).then(
            () => true,
            (e) => (codeOf(e) === 'ENOENT' ? false : Promise.reject(e)),
          ));
        if (taken) throw new StoreFailure('conflict', `${to} already exists`);
        await rename(at(from), at(to));
      } catch (e) {
        throw failure(e, from);
      }
    },

    async removeFolder(path) {
      try {
        await rm(at(path), { recursive: true, force: true });
      } catch (e) {
        throw failure(e, path);
      }
    },
  };
}

/** The entries directly inside `full`, temp files left out. A folder that is not there is no entries, as io.ts promises. */
async function readEntries(full: string): Promise<FolderEntry[]> {
  let listing: Dirent[];
  try {
    listing = await readdir(full, { withFileTypes: true });
  } catch (e) {
    // ENOTDIR too: a path that is a file reads as a folder with nothing in it rather than failing the whole sync.
    if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return [];
    throw e;
  }
  const entries: FolderEntry[] = [];
  for (const dirent of listing) {
    if (isTemp(dirent.name)) continue;
    const path = join(full, dirent.name);
    if (dirent.isDirectory()) {
      entries.push({ name: dirent.name, folder: true });
      continue;
    }
    // A symbolic link is followed; one that leads nowhere is not a file in this folder.
    let info: Stats;
    try {
      info = await stat(path);
    } catch {
      continue;
    }
    entries.push(
      info.isDirectory()
        ? { name: dirent.name, folder: true }
        : { name: dirent.name, folder: false, modified: info.mtime.toISOString() },
    );
  }
  return entries;
}

/** `content` in a new file, synced to the disk, so it can be renamed or linked to its name after this returns. */
async function writeSynced(file: string, content: string | Uint8Array): Promise<void> {
  const handle = await open(file, 'wx');
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * The folder's own entries synced to the disk, so a name just renamed or linked into it survives a crash or a power cut:
 * syncing the file keeps its content, not its name. Without this a device that claimed a letter with `create` could lose
 * its device file after `create` said it succeeded. A system that cannot sync a folder (Windows) says so with one of these
 * codes, and the name is then as safe as that system makes it.
 */
async function syncFolder(folder: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(folder, 'r');
    await handle.sync();
  } catch (e) {
    if (!['EISDIR', 'EINVAL', 'EPERM', 'ENOTSUP'].includes(codeOf(e))) throw e;
  } finally {
    await handle?.close();
  }
}

/**
 * The file at `target` replaced as a whole: written beside it, synced, then renamed over it. A reader sees the old file or
 * the new one, never half of either, and a crash leaves one of the two. The temp file is gone either way.
 */
async function writeWhole(target: string, content: string | Uint8Array): Promise<void> {
  const folder = dirname(target);
  await mkdir(folder, { recursive: true });
  const temp = tempIn(folder);
  try {
    await writeSynced(temp, content);
    await rename(temp, target);
    await syncFolder(folder);
  } catch (e) {
    await unlink(temp).catch(() => undefined);
    throw e;
  }
}

/**
 * The file at `target` created only when there is none. Written beside it, synced, then linked to its name: `link` creates
 * the new name only if it is free, in one step of the file system itself, so two writers cannot both succeed.
 *
 * Not `open(target, 'wx')`: the file would be visible, empty or half-written, to anything that reads the folder meanwhile.
 * Not `rename`: it replaces the file when there is one, which is the overwrite this must refuse.
 */
async function createOnly(target: string, content: string | Uint8Array): Promise<void> {
  const folder = dirname(target);
  await mkdir(folder, { recursive: true });
  const temp = tempIn(folder);
  try {
    await writeSynced(temp, content);
    try {
      await link(temp, target);
    } catch (e) {
      const code = codeOf(e);
      if (code === 'EEXIST') throw new StoreFailure('conflict', `${target} is already there`);
      // A file system without hard links gets a clear refusal, never a check-then-write that two writers could both pass.
      if (NO_LINKS.has(code))
        throw new StoreFailure(
          'transport',
          `${code}: this folder cannot make the hard link a create needs (${target})`,
        );
      throw e;
    }
    // The temp name is unlinked below; the folder is synced after that, so the disk keeps the new name and not the temp one.
  } finally {
    await unlink(temp).catch(() => undefined);
  }
  await syncFolder(folder);
}

/**
 * A file system error as the engine words it. The kind only changes the words a person reads, never what the sync does:
 * every caller treats it like any other failure.
 */
function failure(e: unknown, path: string): Error {
  if (e instanceof StoreFailure) return e;
  const code = codeOf(e);
  if (code === 'ENOSPC' || code === 'EDQUOT') return new StoreFailure('no-space', `${code}: ${path}`);
  // EACCES, EPERM and EROFS land here too: there is no better kind for a folder this person cannot write.
  return new StoreFailure('transport', code ? `${code}: ${path}` : String((e as Error)?.message ?? e));
}
