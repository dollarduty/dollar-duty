// The connector's program, a call at a time: what is asked of it, and its answers checked, never assumed.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as onDisk } from 'node:path';
import { StoreFailure } from '../../engine/sync/io';

/** What the program said when run with some arguments. `code` is null when it was stopped for taking too long. */
export interface Answer {
  code: number | null;
  stdout: string;
  stderr: string;
}
export type Run = (args: string[]) => Promise<Answer>;

/** The most entries the connector lists at once. */
const PAGE = 600;
/** How long one call may take. Long, because the person may be asked to allow it meanwhile. */
const CALL_TIMEOUT = 5 * 60_000;
/** How long the connector is asked to wait for a move or delete before it answers, and how often it is asked. */
const JOB_WAIT = 5_000;
const JOB_CHECKS = 12;

/** Dropbox ignores case in paths. */
export const key = (path: string) => path.toLowerCase().replace(/(.)\/+$/, '$1');

/** Dropbox's hash of a file's content: https://www.dropbox.com/developers/reference/content-hash */
export function contentHash(bytes: Uint8Array): string {
  const whole = createHash('sha256');
  const block = 4 * 1024 * 1024;
  for (let at = 0; at < bytes.length; at += block)
    whole.update(
      createHash('sha256')
        .update(bytes.subarray(at, at + block))
        .digest(),
    );
  return whole.digest('hex');
}

export const runProgram =
  (program: string): Run =>
  (args) =>
    new Promise((resolve, reject) => {
      execFile(program, args, { timeout: CALL_TIMEOUT, maxBuffer: 64 * 1024 * 1024 }, (e, stdout, stderr) => {
        if (!e) resolve({ code: 0, stdout, stderr });
        else if (typeof e.code === 'number') resolve({ code: e.code, stdout, stderr });
        else if (e.killed && !e.code) resolve({ code: null, stdout, stderr });
        else reject(new Error(`The Dropbox connector ${program} can’t be run: ${e.message}`));
      });
    });

export class NotFound extends Error {}

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A refusal in the connector's words. Not `transport`: whatever it is (an approval, most likely), the person has to read it. */
export function refused(what: string, said: string): Error {
  if (/insufficient_space/i.test(said)) return new StoreFailure('no-space', said);
  return new Error(`The Dropbox connector couldn’t ${what}: ${said.trim().slice(0, 500) || 'it gave no reason'}`);
}

/** A folder of this call's own on disk, gone when it ends. */
async function withScratch<T>(act: (file: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(onDisk(tmpdir(), 'dollar-duty-connector-'));
  try {
    return await act(onDisk(folder, 'file'));
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

export type Calls = ReturnType<typeof callsOf>;

/** What the storage asks of the program. */
export function callsOf(run: Run, pageSize = PAGE) {
  /** Runs the program and gives its answer, which must be JSON that says it is ok. */
  async function ask(what: string, args: string[]): Promise<Json> {
    const { code, stdout, stderr } = await run(args);
    if (code === null) throw refused(what, 'it did not answer in time, so whether it was done is not known');
    if (code !== 0) {
      if (/\[NOT_FOUND\]/.test(stderr)) throw new NotFound(`${what}: not found`);
      throw refused(what, stderr || stdout);
    }
    let answer: unknown;
    try {
      answer = JSON.parse(stdout);
    } catch {
      throw refused(what, `its answer can’t be read: ${stdout.slice(0, 200)}`);
    }
    if (!isObject(answer) || answer.ok !== true) throw refused(what, stdout);
    return answer;
  }

  async function tool(what: string, name: string, args: Json): Promise<Json> {
    const answer = await ask(what, ['call-tool', '--name', name, '--arguments-json', JSON.stringify(args)]);
    const content = isObject(answer.result) ? answer.result.structuredContent : undefined;
    if (!isObject(content)) throw refused(what, 'its answer has no content');
    return content;
  }

  /** Every entry in a folder, or in it and all below it. Never part of them: a device left out would look like none. */
  async function listAll(path: string, recursive: boolean): Promise<Json[]> {
    const what = `list ${path}`;
    const size = pageSize;
    const found: Json[] = [];
    let page = await tool(what, 'list_folder', { path, recursive, max_results: size });
    for (;;) {
      if (!Array.isArray(page.entries) || typeof page.has_more !== 'boolean')
        throw refused(what, `its listing can’t be read: it has ${Object.keys(page).join(', ') || 'nothing'}`);
      found.push(...(page.entries as Json[]));
      if (!page.has_more) return found;
      const cursor = page.cursor;
      if (typeof cursor !== 'string' || !cursor) throw refused(what, 'its listing stopped short');
      page = await tool(what, 'list_folder', { cursor });
      if (page.has_more === true && page.cursor === cursor && !(page.entries as unknown[] | undefined)?.length)
        throw refused(what, 'its listing stopped short');
    }
  }

  const download = (path: string): Promise<Buffer> =>
    withScratch(async (file) => {
      const what = `download ${path}`;
      const args = ['call-tool', '--name', 'download', '--arguments-json', JSON.stringify({ path }), '--output', file];
      const { bytes } = await ask(what, args);
      const got = await readFile(file);
      if (got.length !== bytes) throw refused(what, `${got.length} of ${String(bytes)} bytes arrived`);
      return got;
    });

  /** Uploads, replacing what is there, and checks Dropbox has these bytes under this name. */
  const upload = (path: string, bytes: Uint8Array): Promise<void> =>
    withScratch(async (file) => {
      const what = `upload ${path}`;
      await writeFile(file, bytes, { mode: 0o600 });
      const { result } = await ask(what, ['create-file', '--path', path, '--input', file]);
      if (
        !isObject(result) ||
        result.content_hash !== contentHash(bytes) ||
        typeof result.path_display !== 'string' ||
        key(result.path_display) !== key(path)
      )
        throw refused(what, 'what Dropbox holds is not what was sent');
    });

  /** Moves or deletes, and waits for how it went: the program succeeds as soon as Dropbox has been asked. */
  async function job(what: string, name: 'move' | 'delete', args: Json): Promise<void> {
    let state = await tool(what, name, args);
    const id = state.operation_id;
    for (let i = 0; state.status === 'in_progress'; i++) {
      if (typeof id !== 'string' || i >= JOB_CHECKS)
        throw refused(what, 'it did not finish in time, so whether it was done is not known');
      state = await tool(what, 'check_job_status', { operation_id: id, wait_ms: JOB_WAIT });
    }
    const result = state[`${name}_result`];
    const entries = isObject(result) ? result.entries : undefined;
    const entry: unknown = Array.isArray(entries) && entries.length === 1 ? entries[0] : undefined;
    if (state.status !== 'completed' || !isObject(entry)) throw refused(what, JSON.stringify(state));
    if (entry.entry_status === 'success') return;
    const why = isObject(entry.failure) ? String(entry.failure.error_code ?? '') : '';
    if (/not_found/i.test(why)) throw new NotFound(`${what}: ${why}`);
    if (/(^|\/)conflict(\/|$)/.test(why)) throw new StoreFailure('conflict', why);
    throw refused(what, JSON.stringify(entry));
  }

  return { listAll, download, upload, job };
}
