// An assistant's Dropbox connector as a program, over a folder on disk in place of Dropbox. Its answers have the shapes
// Muse's /opt/hatch/bin/dropbox gave when tried on 2026-12-31: listings, uploads, downloads, moves and their jobs, and a
// folder that isn't there. Assumed, not yet seen: `delete` answering as `move` does.
//
// It also runs by itself (node fake-connector.ts <root> <words...>), so the real client can be tried on a real program.
import { createHash, randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

interface Said {
  code: number;
  stdout: string;
  stderr: string;
}

/** Its own notes, beside the budgets: never listed. */
const JOBS = '.fake-jobs';

/** Dropbox's content hash, for the files under 4 MB there are here. */
function hashOf(bytes: Buffer): string {
  const whole = createHash('sha256');
  if (bytes.length) whole.update(createHash('sha256').update(bytes).digest());
  return whole.digest('hex');
}

const seconds = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;

export function fakeConnector(root: string, args: readonly string[]): Said {
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at < 0 ? '' : args[at + 1];
  };
  const at = (path: string) => join(root, path);
  const say = (value: unknown): Said => ({ code: 0, stdout: `${JSON.stringify(value)}\n`, stderr: '' });
  const fail = (text: string): Said => ({ code: 1, stdout: '', stderr: `Error: MCP tool failed: ${text}\n` });
  const missing = () => fail('[NOT_FOUND] File not found (reason: FILE_NOT_FOUND)');

  if (args[0] === 'create-file') {
    const path = option('--path');
    const bytes = readFileSync(option('--input'));
    mkdirSync(dirname(at(path)), { recursive: true });
    const temp = join(root, `${JOBS}-${randomUUID()}`);
    writeFileSync(temp, bytes);
    renameSync(temp, at(path));
    return say({
      http_status: 200,
      input_bytes: bytes.length,
      ok: true,
      result: { content_hash: hashOf(bytes), name: basename(path), path_display: path, size: bytes.length },
    });
  }

  const name = option('--name');
  const given = JSON.parse(option('--arguments-json'));
  const result = (structuredContent: unknown) =>
    say({
      ok: true,
      result: { content: [{ text: JSON.stringify(structuredContent), type: 'text' }], structuredContent },
      tool_name: name,
    });

  if (name === 'download') {
    if (!existsSync(at(given.path)) || statSync(at(given.path)).isDirectory()) return missing();
    copyFileSync(at(given.path), option('--output'));
    return say({ bytes: statSync(at(given.path)).size, ok: true, saved_file: option('--output') });
  }

  if (name === 'list_folder') {
    const {
      path,
      recursive,
      from = 0,
      max_results: size,
    } = given.cursor ? JSON.parse(Buffer.from(given.cursor, 'base64').toString()) : given;
    if (!existsSync(at(path))) return missing();
    const found: unknown[] = [];
    const walk = (folder: string) => {
      for (const name of readdirSync(at(folder)).sort()) {
        if (name.startsWith(JOBS)) continue;
        const here = `${folder.replace(/\/$/, '')}/${name}`;
        const info = statSync(at(here), { throwIfNoEntry: false });
        if (!info) continue;
        // Listing all below a folder, it leaves out path_display.
        const both = {
          modified_time: seconds(info.mtime),
          name,
          path: `ns:1/${here}`,
          ...(!recursive && { path_display: here }),
        };
        if (info.isDirectory()) {
          found.push({ ...both, folder: {}, object_type: 'folder' });
          if (recursive) walk(here);
        } else found.push({ ...both, file: { size: info.size }, file_id: `id:${info.ino}`, object_type: 'file' });
      }
    };
    walk(path);
    const more = from + size < found.length;
    return result({
      cursor: more
        ? Buffer.from(JSON.stringify({ path, recursive, from: from + size, max_results: size })).toString('base64')
        : '',
      entries: found.slice(from, from + size),
      has_more: more,
    });
  }

  if (name === 'move' || name === 'delete') {
    const [{ source_path: from, destination_path: to }] = given.entries;
    let failure = '';
    try {
      const folder = statSync(at(from)).isDirectory();
      if (name === 'delete') rmSync(at(from), { recursive: true });
      else {
        mkdirSync(dirname(at(to)), { recursive: true });
        if (folder && existsSync(at(to))) failure = 'to/conflict';
        else if (folder) renameSync(at(from), at(to));
        else {
          // One step of the file system, as Dropbox's own refusal is one step there.
          linkSync(at(from), at(to));
          unlinkSync(at(from));
        }
      }
    } catch (e) {
      failure = (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'to/conflict' : 'from_lookup/not_found';
    }
    const id = randomUUID();
    mkdirSync(join(root, JOBS), { recursive: true });
    const entry = failure
      ? { entry_index: 0, entry_status: 'failed', failure: { error_code: failure, message: 'refused' } }
      : { entry_index: 0, entry_status: 'success' };
    writeFileSync(
      join(root, JOBS, id),
      JSON.stringify({ [`${name}_result`]: { entries: [entry] }, result_type: name, status: 'completed' }),
    );
    return result({ operation_id: id, recommended_poll_after_ms: 1000, status: 'in_progress' });
  }

  if (name === 'check_job_status')
    return result(JSON.parse(readFileSync(join(root, JOBS, given.operation_id), 'utf8')));
  return fail(`[UNKNOWN] no tool ${name}`);
}

if (process.argv[1]?.endsWith('fake-connector.ts')) {
  const { code, stdout, stderr } = fakeConnector(process.argv[2], process.argv.slice(3));
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = code;
}
