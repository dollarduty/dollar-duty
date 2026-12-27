// The ports a budget folder is read and written through, and the join of its paths. Storage-agnostic.



/**
 * What a store throws when it can say why a request failed. The kind only changes the words the person reads, never what
 * the sync does: every caller treats it like any other failure.
 */
export class StoreFailure extends Error {
  constructor(
    readonly kind: 'signed-out' | 'conflict' | 'no-space' | 'transport',
    /** What the store said, kept for the words (e.g. Dropbox's error_summary). */
    readonly detail: string,
  ) {
    super(`${kind}: ${detail}`);
  }
}

export interface SyncIO {
  /** Entry names directly inside a folder; [] when it does not exist. */
  list(path: string): Promise<string[]>;
  read(path: string): Promise<string>;
  /** Replace a file as a whole (readers never see a partial file). */
  write(path: string, content: string): Promise<void>;
  /**
   * Create a file that must not exist yet; rejects if it does. The check and the write must be one step in the storage
   * itself (as Dropbox's "add" upload is): two devices creating the same path at once must not both succeed, since a
   * device registers its letter this way (exchange.ts) and never overwrites a diff another device wrote (publish.ts).
   */
  create(path: string, content: string): Promise<void>;
}

/** A folder's entries with what a budget picker needs to know of them. */
export interface FolderEntry {
  name: string;
  folder: boolean;
  /** When a file last changed in the storage (ISO 8601); folders have none. */
  modified?: string;
}

/** Storage that can also be browsed, to find the budgets in it, and keep the backups desktop keeps (zip files). */
export interface BrowseIO extends SyncIO {
  /** Entries directly inside a folder; [] when it does not exist. */
  entries(path: string): Promise<FolderEntry[]>;
  /** A file's bytes, for one that isn't text (a .y4backup). */
  readBytes(path: string): Promise<Uint8Array>;
  /** Creates a file of bytes that must not exist yet, as `create` does. */
  createBytes(path: string, content: Uint8Array): Promise<void>;
  /** Deletes a file, as desktop deletes old backups; a file already gone is no error. */
  remove(path: string): Promise<void>;
  /** Moves a folder and everything in it to `to`, which must not exist yet; rejects if it does, moving nothing. */
  moveFolder(from: string, to: string): Promise<void>;
  /** Deletes a folder and everything in it (Dropbox keeps it among its deleted files); a folder already gone is no error. */
  removeFolder(path: string): Promise<void>;
}

export const join = (...p: string[]) => p.join('/').replace(/\/+/g, '/');
