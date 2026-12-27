// A budget folder on this Mac, for the harness and tests that read local copies of fixtures and backups: each file
// replaced as a whole, and a file created only when it does not exist yet. Not a client of the budget: every client
// reaches the budget through Dropbox (src/adapters/dropbox), which also sees files this disk does not have yet.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { BrowseIO } from '../../src/engine/sync';

export const nodeIO: BrowseIO = {
  async list(path) {
    return existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : [];
  },
  async entries(path) {
    if (!existsSync(path) || !statSync(path).isDirectory()) return [];
    return readdirSync(path).map((name) => {
      const s = statSync(`${path}/${name}`);
      return s.isDirectory() ? { name, folder: true } : { name, folder: false, modified: s.mtime.toISOString() };
    });
  },
  async read(path) {
    return readFileSync(path, 'utf8');
  },
  async write(path, content) {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, content);
    renameSync(tmp, path);
  },
  async create(path, content) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { flag: 'wx' });
  },
  async readBytes(path) {
    return new Uint8Array(readFileSync(path));
  },
  async createBytes(path, content) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { flag: 'wx' });
  },
  async remove(path) {
    rmSync(path, { force: true });
  },
  async moveFolder(from, to) {
    if (from.toLowerCase() !== to.toLowerCase() && existsSync(to)) throw new Error(`Already exists: ${to}`);
    renameSync(from, to);
  },
  async removeFolder(path) {
    rmSync(path, { recursive: true, force: true });
  },
};
