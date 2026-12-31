// A budget's folder as the connector lists it: whole, in one call.
import { createHash } from 'node:crypto';
import type { FolderEntry } from '../../engine/sync/io';
import { type Calls, type Json, key, NotFound, refused, isObject } from './program';

/** What a file is called until it is moved to its name: hidden, never parseable as a budget file, and left out of listings. */
export const TEMP_SUFFIX = '.dollar-duty-tmp';

export interface Listed {
  /** Names the file's content: another id, time or size is another content. */
  key: string;
  size: number;
  modified: number;
}

export interface Tree {
  /** Each folder's entries, by the folder's path in lower case. */
  folders: Map<string, FolderEntry[]>;
  /** Each file, by its path in lower case. */
  files: Map<string, Listed>;
}

export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
export const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * Where an entry is. A listing of all below a folder has no path_display, only a path that starts with the id of the
 * Dropbox it is in: "ns:123//YNAB/…".
 */
function pathOf({ path_display: shown, path }: Json): string | null {
  if (typeof shown === 'string') return shown;
  return typeof path === 'string' ? (/^ns:\d+\/(\/.+)$/s.exec(path)?.[1] ?? null) : null;
}

/** A folder as Dropbox lists it, or it and all below it. One that isn't there is empty. */
export async function readTree({ listAll }: Calls, root: string, recursive: boolean): Promise<Tree> {
  const tree: Tree = { folders: new Map(), files: new Map() };
  let entries: Json[];
  try {
    entries = await listAll(root, recursive);
  } catch (e) {
    if (e instanceof NotFound) return tree;
    throw e;
  }
  const top = key(root);
  for (const e of entries) {
    const { name, object_type: type } = e;
    const path = pathOf(e);
    if (typeof name !== 'string' || path === null || (type !== 'file' && type !== 'folder'))
      throw refused(`list ${root}`, `it listed something that can’t be read: ${JSON.stringify(e)}`);
    const at = key(path);
    if (at === top) continue;
    if (!at.startsWith(top === '/' ? '/' : `${top}/`)) throw refused(`list ${root}`, `it listed ${path}`);
    if (name.endsWith(TEMP_SUFFIX)) continue;
    const parent = parentOf(at);
    const siblings = tree.folders.get(parent) ?? [];
    tree.folders.set(parent, siblings);
    if (type === 'folder') {
      siblings.push({ name, folder: true });
      continue;
    }
    const modified = typeof e.modified_time === 'string' ? Date.parse(e.modified_time) : Number.NaN;
    siblings.push({
      name,
      folder: false,
      ...(!Number.isNaN(modified) && { modified: new Date(modified).toISOString() }),
    });
    const size = isObject(e.file) ? e.file.size : undefined;
    if (typeof size === 'number' && typeof e.file_id === 'string' && !Number.isNaN(modified))
      tree.files.set(at, { key: sha([at, e.file_id, modified, size].join('\n')), size, modified });
  }
  return tree;
}
