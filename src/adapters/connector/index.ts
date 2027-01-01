// A budget folder in Dropbox reached through an assistant's own Dropbox connector: a program on the assistant's computer
// (Muse's /opt/hatch/bin/dropbox) that lists, downloads, uploads and moves files with a sign-in only the assistant's host
// holds. It is for a computer that can't sign in to Dropbox itself. It keeps the promises of src/engine/sync/io.ts
// (test/support/storage-contract.ts) with what that program gives:
// - Its upload always replaces, so `create` uploads under a name of its own and then moves that file to the one asked for,
//   without renaming: Dropbox refuses the move when the name is taken, so two devices never both create the same file.
// - Its answers are checked, never assumed: a move is asked for and then followed to its end, and a listing that stops
//   short, or an upload Dropbox hashed differently, is a failure.
// - A call takes a second or more, so a budget is listed whole in one, and files are kept on this disk between runs, each
//   under the id, time and size Dropbox lists it with.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join as onDisk } from 'node:path';
import { type BrowseIO, type FolderEntry, StoreFailure } from '../../engine/sync/io';
import { parentOf, readTree, sha, TEMP_SUFFIX, type Tree } from './listing';
import { callsOf, key, NotFound, type Run, runProgram } from './program';

export { type Answer, contentHash } from './program';

export interface ConnectorOptions {
  /** The connector's program. */
  program: string;
  /** Where downloaded files are kept between runs, readable only by this user. */
  copies: string;
  /** Runs the program, for tests. */
  run?: Run;
  /** The most entries asked for in one listing, for tests. */
  pageSize?: number;
  now?: () => number;
}

/**
 * How long a listing answers for, unless this device writes sooner. A sync asks for the same few folders many times over;
 * what another device wrote seconds ago may be seconds from reaching Dropbox anyway, and `create` never relies on a listing.
 */
const LISTING_AGE = 5_000;
/**
 * A file changed this recently is not kept. Dropbox dates files to the second, so a second change within one could leave
 * the same time and size; one older than this when it was downloaded gets another time if it ever changes again.
 */
const SETTLED = 60_000;
/**
 * Or this much older than the newest file in the listing it was downloaded after: by Dropbox's own clock, its second is
 * over. Two seconds, not one, as Dropbox's servers may differ by a little.
 */
const OVERTAKEN = 2_000;

interface Listing {
  at: number;
  done: boolean;
  tree: Promise<Tree>;
}

/** The budget a path is in, or is: /YNAB/Name~1234.ynab4. Null for a folder that holds budgets. */
const budgetOf = (path: string) => /^.*?\.ynab4(?=\/|$)/i.exec(path)?.[0] ?? null;

export function connectorFolder(options: ConnectorOptions): BrowseIO {
  const calls = callsOf(options.run ?? runProgram(options.program), options.pageSize);
  const { download, upload, job } = calls;
  const now = options.now ?? Date.now;
  const listings = new Map<string, Listing>();

  const copiesOf = (budget: string) => onDisk(options.copies, sha(key(budget)).slice(0, 16));

  /** Deletes the copies of files that are gone from the budget, or have changed. */
  async function dropOld(budget: string, tree: Tree): Promise<void> {
    const current = new Set([...tree.files.values()].map((f) => f.key));
    const folder = copiesOf(budget);
    for (const name of await readdir(folder).catch(() => [] as string[]))
      if (!current.has(name) && !name.endsWith('.tmp')) await rm(onDisk(folder, name), { force: true });
  }

  /** The budget as listed a moment ago, or anew. */
  function listing(budget: string): Promise<Tree> {
    const k = key(budget);
    let l = listings.get(k);
    if (!l || (l.done && now() - l.at > LISTING_AGE)) {
      const fresh: Listing = { at: now(), done: false, tree: readTree(calls, budget, true) };
      fresh.tree.then(
        (tree) => {
          fresh.done = true;
          void dropOld(budget, tree).catch(() => undefined);
        },
        () => {
          if (listings.get(k) === fresh) listings.delete(k);
        },
      );
      listings.set(k, fresh);
      l = fresh;
    }
    return l.tree;
  }

  /** Does something to the budget at `path`, after which what was listed of it no longer holds, however it ended. */
  async function changing<T>(path: string, act: () => Promise<T>): Promise<T> {
    try {
      return await act();
    } finally {
      const budget = budgetOf(path);
      if (budget) listings.delete(key(budget));
    }
  }

  /** Dropbox refuses this when `to` is taken. */
  const move = (from: string, to: string) =>
    job(`move ${from} to ${to}`, 'move', {
      entries: [{ source_path: from, destination_path: to }],
      autorename: false,
    });

  async function removeAt(path: string): Promise<void> {
    try {
      await job(`delete ${path}`, 'delete', { entries: [{ source_path: path }] });
    } catch (e) {
      if (!(e instanceof NotFound)) throw e;
    }
  }

  async function createOnly(path: string, bytes: Uint8Array): Promise<void> {
    const temp = `${parentOf(path).replace(/\/$/, '')}/.${randomUUID()}${TEMP_SUFFIX}`;
    await upload(temp, bytes);
    try {
      await move(temp, path);
    } catch (e) {
      // Only a refused move surely left it: after any other failure Dropbox may still be moving it.
      if (e instanceof StoreFailure && e.kind === 'conflict') await removeAt(temp).catch(() => undefined);
      throw e;
    }
  }

  async function entries(path: string): Promise<FolderEntry[]> {
    const budget = budgetOf(path);
    const tree = budget ? await listing(budget) : await readTree(calls, path, false);
    return (tree.folders.get(key(path)) ?? []).map((e) => ({ ...e }));
  }

  return {
    entries,
    list: async (path) => (await entries(path)).map((e) => e.name),

    async read(path) {
      const budget = budgetOf(path);
      const files = budget ? (await listing(budget)).files : undefined;
      const listed = files?.get(key(path));
      if (!budget || !files || !listed) return (await download(path)).toString('utf8');
      const folder = copiesOf(budget);
      const copy = onDisk(folder, listed.key);
      const have = await readFile(copy).catch(() => null);
      if (have?.length === listed.size) return have.toString('utf8');
      const newest = [...files.values()].reduce((latest, f) => Math.max(latest, f.modified), 0);
      const settled = now() - listed.modified > SETTLED || newest - listed.modified >= OVERTAKEN;
      const bytes = await download(path);
      // Keeping it only saves time, so failing to is no failure.
      if (settled && bytes.length === listed.size)
        try {
          await mkdir(folder, { recursive: true, mode: 0o700 });
          const temp = `${copy}.${randomUUID()}.tmp`;
          await writeFile(temp, bytes, { mode: 0o600 });
          await rename(temp, copy);
        } catch {
          // Downloaded again next time.
        }
      return bytes.toString('utf8');
    },

    /** Not kept: backups are read rarely, and are large. */
    readBytes: async (path) => new Uint8Array(await download(path)),

    write: (path, content) => changing(path, () => upload(path, Buffer.from(content, 'utf8'))),
    create: (path, content) => changing(path, () => createOnly(path, Buffer.from(content, 'utf8'))),
    createBytes: (path, content) => changing(path, () => createOnly(path, content)),
    remove: (path) => changing(path, () => removeAt(path)),
    moveFolder: (from, to) => changing(to, () => changing(from, () => move(from, to))),
    removeFolder: (path) => changing(path, () => removeAt(path)),
  };
}
