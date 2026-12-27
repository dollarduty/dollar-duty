// Dropbox's HTTP API over a folder on disk, for running the real Dropbox client (src/adapters/dropbox) without the network: listing,
// downloading with a revision, uploading, where "add" refuses a file that is already there as Dropbox does (409), and deleting.
//
// A file's content is bytes, as Dropbox keeps it: files/download answers with the bytes that were uploaded, whatever they are
// (https://www.dropbox.com/developers/documentation/http/documentation#files-download), and so a .y4backup comes back whole.
// Each endpoint's error is Dropbox's: path/not_found for a path that isn't there (#files-list_folder, #files-download) and
// path_lookup/not_found for one that is already gone (#files-delete_v2), and to/conflict for a move onto a taken name
// (#files-move_v2).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Fetch } from '../../src/adapters/dropbox';

/** A token the fake accepts: unexpired and with an account id, so nothing asks for a refresh or the account. */
export const FAKE_TOKEN = {
  accessToken: 'token',
  refreshToken: 'refresh',
  expiresAt: Date.now() + 3_600_000,
  appKey: 'key',
  accountId: 'dbid:test',
};

const rev = (content: string | Uint8Array) => createHash('sha1').update(content).digest('hex').slice(0, 16);

/** Dropbox whose root is `root` on disk. `uploads` lists each upload as Dropbox saw it, refused ones too. */
export function fakeDropbox(root: string) {
  const uploads: { path: string; mode: string; refused: boolean }[] = [];
  const disk = (path: string) => join(root, path);
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  const fetch: Fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith('/2/files/list_folder')) {
      const { path } = JSON.parse(String(init?.body)) as { path: string };
      const at = disk(path);
      if (!existsSync(at) || !statSync(at).isDirectory()) return json(409, '{"error_summary":"path/not_found/"}');
      const entries = readdirSync(at).map((name) => {
        const s = statSync(join(at, name));
        const p = `${path}/${name}`;
        return s.isDirectory()
          ? { '.tag': 'folder', name, path_display: p }
          : {
              '.tag': 'file',
              name,
              path_display: p,
              server_modified: s.mtime.toISOString(),
              rev: rev(readFileSync(join(at, name))),
            };
      });
      return json(200, { entries, cursor: '', has_more: false });
    }
    if (url.endsWith('/2/files/delete_v2')) {
      const { path } = JSON.parse(String(init?.body)) as { path: string };
      if (!existsSync(disk(path))) return json(409, '{"error_summary":"path_lookup/not_found/"}');
      rmSync(disk(path), { recursive: true });
      return json(200, { metadata: { '.tag': 'file', name: path.split('/').pop() } });
    }
    if (url.endsWith('/2/files/move_v2')) {
      const { from_path, to_path } = JSON.parse(String(init?.body)) as { from_path: string; to_path: string };
      if (!existsSync(disk(from_path))) return json(409, '{"error_summary":"from_lookup/not_found/"}');
      if (existsSync(disk(to_path))) return json(409, '{"error_summary":"to/conflict/folder/"}');
      mkdirSync(dirname(disk(to_path)), { recursive: true });
      renameSync(disk(from_path), disk(to_path));
      return json(200, { metadata: { '.tag': 'folder', name: to_path.split('/').pop() } });
    }
    const arg = JSON.parse(headers.get('Dropbox-API-Arg') ?? '{}') as { path: string; mode?: string };
    if (url.endsWith('/2/files/download')) {
      if (!existsSync(disk(arg.path))) return json(409, '{"error_summary":"path/not_found/"}');
      const content = readFileSync(disk(arg.path));
      return new Response(content, {
        status: 200,
        headers: { 'Dropbox-API-Result': JSON.stringify({ rev: rev(content) }) },
      });
    }
    if (url.endsWith('/2/files/upload')) {
      const refused = arg.mode === 'add' && existsSync(disk(arg.path));
      uploads.push({ path: arg.path, mode: arg.mode ?? 'add', refused });
      if (refused) return json(409, '{"error_summary":"path/conflict/file/"}');
      mkdirSync(dirname(disk(arg.path)), { recursive: true });
      writeFileSync(disk(arg.path), init?.body as Uint8Array);
      return json(200, { rev: 'new' });
    }
    return json(400, `fake Dropbox has no ${url}`);
  };
  return { fetch, uploads };
}
