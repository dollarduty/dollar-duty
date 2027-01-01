// The storage behind an assistant's Dropbox connector (src/adapters/connector): the storage contract, run on a fake of that
// program, and what only it can be held to: it follows a move to its end, never takes part of a listing for all of it, and
// reads a file it kept only while Dropbox still lists that one.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Answer, connectorFolder, contentHash } from '../../src/adapters/connector';
import { StoreFailure } from '../../src/engine/sync';
import { fakeConnector } from '../support/fake-connector';
import { storageContract } from '../support/storage-contract';

const BUDGET = '/YNAB/Two~D293CE43.ynab4';
const DEVICES = `${BUDGET}/data1~D830554C/devices`;

storageContract('an assistant’s Dropbox connector', async () => {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-connector-contract-'));
  const root = join(work, 'dropbox');
  mkdirSync(root);
  const run = async (args: string[]) => fakeConnector(root, args);
  const io = connectorFolder({ program: 'none', copies: join(work, 'copies'), run });
  return { io, root, cleanup: () => rmSync(work, { recursive: true, force: true }) };
});

describe('an assistant’s Dropbox connector', () => {
  let work: string;
  let root: string;
  let calls: string[];
  /** What the program says instead, for a call that is to go another way. */
  let instead: (tool: string, said: Answer, args: string[]) => Answer;
  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'dollar-duty-connector-'));
    root = join(work, 'dropbox');
    mkdirSync(join(root, DEVICES), { recursive: true });
    calls = [];
    instead = (_, said) => said;
  });
  afterEach(() => rmSync(work, { recursive: true, force: true }));

  const open = (o: { pageSize?: number; now?: () => number } = {}) =>
    connectorFolder({
      program: 'none',
      copies: join(work, 'copies'),
      run: async (args) => {
        const tool = args[0] === 'call-tool' ? args[2] : args[0];
        calls.push(tool);
        return instead(tool, fakeConnector(root, args), args);
      },
      ...o,
    });
  const answer = (structuredContent: unknown): Answer => ({
    code: 0,
    stdout: JSON.stringify({ ok: true, result: { structuredContent } }),
    stderr: '',
  });
  /** A file another device wrote, changed `ago` milliseconds back. */
  const plant = (path: string, text: string, ago = 3_600_000) => {
    writeFileSync(join(root, path), text);
    const at = new Date(Date.now() - ago);
    utimesSync(join(root, path), at, at);
  };

  it('fails a create whose move Dropbox refused, though the program itself succeeded, and leaves nothing behind', async () => {
    plant(`${DEVICES}/C.ydevice`, 'another device');
    await expect(open().create(`${DEVICES}/C.ydevice`, 'mine')).rejects.toMatchObject({ kind: 'conflict' });
    expect(readdirSync(join(root, DEVICES))).toEqual(['C.ydevice']);
  });

  it('takes the refusal Dropbox gives two moves at the same moment as a conflict too', async () => {
    instead = (tool, said) =>
      tool === 'check_job_status'
        ? answer({
            move_result: {
              entries: [{ entry_status: 'failed', failure: { error_code: 'from_write/conflict' } }],
            },
            status: 'completed',
          })
        : said;
    await expect(open().create(`${DEVICES}/C.ydevice`, 'mine')).rejects.toBeInstanceOf(StoreFailure);
  });

  it('never says a create was done when the move does not finish', async () => {
    instead = (tool, said) => (tool === 'check_job_status' ? answer({ status: 'in_progress' }) : said);
    await expect(open().create(`${DEVICES}/C.ydevice`, 'mine')).rejects.toThrow(/not known/);
    expect(calls).not.toContain('delete');
  });

  it('refuses an upload Dropbox holds other bytes of', async () => {
    instead = (tool, said) =>
      tool === 'create-file'
        ? { ...said, stdout: said.stdout.replace(/"content_hash":"\w{4}/, '"content_hash":"0000') }
        : said;
    await expect(open().write(`${DEVICES}/C.ydevice`, 'mine')).rejects.toThrow(/not what was sent/);
  });

  it('hashes as Dropbox does', () => {
    // As Muse's connector answered for these, on 2026-12-31.
    expect(contentHash(Buffer.from('alpha-content-A\n'))).toBe(
      '26feec45dd3108fe0efe4730161426897025e337cd90dbc085ed26e6075fc26f',
    );
    expect(contentHash(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('lists a folder of more entries than one answer holds whole', async () => {
    for (let i = 0; i < 7; i++) plant(`${DEVICES}/${i}.ydevice`, String(i));
    expect(await open({ pageSize: 3 }).list(DEVICES)).toHaveLength(7);
  });

  it('fails rather than give part of a listing', async () => {
    for (let i = 0; i < 7; i++) plant(`${DEVICES}/${i}.ydevice`, String(i));
    instead = (tool, said) =>
      tool === 'list_folder' ? { ...said, stdout: said.stdout.replace(/"cursor":"[^"]+"/g, '"cursor":""') } : said;
    await expect(open({ pageSize: 3 }).list(DEVICES)).rejects.toThrow(/stopped short/);
  });

  it('says what the connector said when a call is refused', async () => {
    instead = () => ({ code: 1, stdout: '', stderr: 'Error: approval denied' });
    await expect(open().list(DEVICES)).rejects.toThrow(/approval denied/);
  });

  it('lists the budget once for all its folders, and anew after five seconds', async () => {
    plant(`${DEVICES}/A.ydevice`, 'A');
    let now = Date.now();
    const io = open({ now: () => now });
    await io.list(BUDGET);
    await io.list(DEVICES);
    expect(calls).toEqual(['list_folder']);
    plant(`${DEVICES}/B.ydevice`, 'B');
    now += 5_001;
    expect(await io.list(DEVICES)).toEqual(['A.ydevice', 'B.ydevice']);
  });

  it('sees its own write in the next listing', async () => {
    const io = open();
    await io.list(BUDGET);
    await io.create(`${DEVICES}/C.ydevice`, 'mine');
    expect(await io.list(DEVICES)).toEqual(['C.ydevice']);
  });

  it('downloads a file once for several runs, and again when another device has changed it', async () => {
    plant(`${DEVICES}/A.ydevice`, 'one');
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('one');
    calls.length = 0;
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('one');
    expect(calls).toEqual(['list_folder']);
    plant(`${DEVICES}/A.ydevice`, 'two', 1_800_000);
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('two');
  });

  it('keeps no copy of a file changed a moment ago: a second change within a second would look the same', async () => {
    plant(`${DEVICES}/A.ydevice`, 'one', 0);
    const at = new Date(Math.floor(Date.now() / 1000) * 1000);
    utimesSync(join(root, DEVICES, 'A.ydevice'), at, at);
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('one');
    writeFileSync(join(root, DEVICES, 'A.ydevice'), 'two');
    utimesSync(join(root, DEVICES, 'A.ydevice'), at, at);
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('two');
  });

  it('keeps a file changed a moment ago once Dropbox lists another changed two seconds later', async () => {
    plant(`${DEVICES}/A.ydevice`, 'one', 10_000);
    plant(`${DEVICES}/B.ydevice`, 'newest', 5_000);
    const io = open();
    expect(await io.read(`${DEVICES}/A.ydevice`)).toBe('one');
    expect(await io.read(`${DEVICES}/B.ydevice`)).toBe('newest');
    calls.length = 0;
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('one');
    expect(calls).toEqual(['list_folder']);
    // The newest may still change within its second.
    await open().read(`${DEVICES}/B.ydevice`);
    expect(calls).toContain('download');
    // Written again, it has another time.
    plant(`${DEVICES}/A.ydevice`, 'two', 1_000);
    expect(await open().read(`${DEVICES}/A.ydevice`)).toBe('two');
  });

  it('reads back what it just wrote from Dropbox, not from a copy', async () => {
    plant(`${DEVICES}/A.ydevice`, 'one');
    const io = open();
    await io.read(`${DEVICES}/A.ydevice`);
    await io.write(`${DEVICES}/A.ydevice`, 'two');
    calls.length = 0;
    expect(await io.read(`${DEVICES}/A.ydevice`)).toBe('two');
    expect(calls).toEqual(['list_folder', 'download']);
  });

  it('runs a real program, handing over names a shell would trip on', async () => {
    const program = join(work, 'dropbox-program');
    const script = join(__dirname, '..', 'support', 'fake-connector.ts');
    writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${script}" "${root}" "$@"\n`, { mode: 0o755 });
    const io = connectorFolder({ program, copies: join(work, 'copies') });
    const path = `/YNAB/It's "$HOME" & Co~1A2B3C4D.ynab4/Budget.ymeta`;
    await io.create(path, '₹ 🙂');
    expect(await io.read(path)).toBe('₹ 🙂');
    await expect(io.create(path, 'again')).rejects.toMatchObject({ kind: 'conflict' });
    await expect(io.read('/YNAB/none.txt')).rejects.toThrow(/not found/);
  });

  it('says the program can’t be run when it isn’t there', async () => {
    const io = connectorFolder({ program: join(work, 'nothing'), copies: join(work, 'copies') });
    await expect(io.list('/YNAB')).rejects.toThrow(/can’t be run/);
    expect(existsSync(join(work, 'copies'))).toBe(false);
  });
});
