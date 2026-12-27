import type { BrowseIO, FolderEntry } from './io';

/** In-memory budget folders, used by tests and the demo budget. */
export class MemoryIO implements BrowseIO {
  /** When files were last changed, as the storage reports it; files left out have no date. */
  readonly modified = new Map<string, string>();

  constructor(public files = new Map<string, string>()) {}

  /** A copy of every file, to compare a folder before and after a run. */
  snapshot(): Map<string, string> {
    return new Map(this.files);
  }

  async list(path: string): Promise<string[]> {
    return (await this.entries(path)).map((e) => e.name);
  }

  async entries(path: string): Promise<FolderEntry[]> {
    const prefix = `${path.replace(/\/+$/, '')}/`;
    const found = new Map<string, FolderEntry>();
    for (const key of this.files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const [name, ...rest] = key.slice(prefix.length).split('/');
      const folder = rest.length > 0;
      const modified = folder ? undefined : this.modified.get(key);
      found.set(name, { name, folder: folder || Boolean(found.get(name)?.folder), ...(modified && { modified }) });
    }
    return [...found.values()];
  }

  async read(path: string): Promise<string> {
    const content = this.files.get(path);
    if (content === undefined) throw new Error(`Not found: ${path}`);
    return content;
  }

  async write(path: string, content: string): Promise<void> {
    this.files.set(path, content);
  }

  async create(path: string, content: string): Promise<void> {
    if (this.files.has(path)) throw new Error(`Already exists: ${path}`);
    this.files.set(path, content);
  }

  /** Bytes are kept one character per byte. */
  async readBytes(path: string): Promise<Uint8Array> {
    const content = await this.read(path);
    return Uint8Array.from(content, (c) => c.charCodeAt(0));
  }

  async createBytes(path: string, content: Uint8Array): Promise<void> {
    await this.create(path, Array.from(content, (b) => String.fromCharCode(b)).join(''));
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
    this.modified.delete(path);
  }

  async moveFolder(from: string, to: string): Promise<void> {
    const [src, dst] = [`${from}/`, `${to}/`];
    if ([...this.files.keys()].some((k) => k.toLowerCase().startsWith(dst.toLowerCase())))
      throw new Error(`Already exists: ${to}`);
    for (const [k, v] of [...this.files]) {
      if (!k.startsWith(src)) continue;
      const moved = dst + k.slice(src.length);
      this.files.delete(k);
      this.files.set(moved, v);
      const at = this.modified.get(k);
      this.modified.delete(k);
      if (at) this.modified.set(moved, at);
    }
  }

  async removeFolder(path: string): Promise<void> {
    for (const k of [...this.files.keys()]) if (k.startsWith(`${path}/`)) await this.remove(k);
  }
}
