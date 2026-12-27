// The local folder storage (src/adapters/local): the storage contract run on a folder on disk, and what only a folder on
// disk can be held to — its temp files stay out of every listing, a path that climbs out of the folder is refused, no temp
// file is left behind when a write succeeds or fails, and two processes racing to create the same files cannot both win.
//
// Every folder here is made with mkdtempSync under the system's temporary folder, and removed after the test: never the
// person's own budget folder.
import { type ChildProcess, fork } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localFolder } from '../../src/adapters/local';
import { type BrowseIO, join as inBudget } from '../../src/engine/sync';
import { storageContract } from '../support/storage-contract';

/** The paths the sync builds for the sample budget's devices. */
const DEVICES = '/YNAB/Two~D293CE43.ynab4/data1~D830554C/devices';

/** How many paths the two processes race on. */
const RACE_PATHS = 50;

storageContract('a local folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dollar-duty-local-contract-'));
  return { io: localFolder(root), root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
});

describe('a local folder on disk', () => {
  // A folder of its own for each test: `root` is what the storage is given, and `work` is its parent, where a path that
  // climbs out would land.
  let work: string;
  let root: string;
  let io: BrowseIO;
  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'dollar-duty-local-'));
    root = join(work, 'budget');
    io = localFolder(root);
  });
  afterEach(() => rmSync(work, { recursive: true, force: true }));

  const tempFiles = (folder: string) => readdirSync(folder).filter((name) => name.endsWith('.dollar-duty-tmp'));

  it('leaves its temp files out of list and entries, and only those', async () => {
    mkdirSync(join(root, DEVICES), { recursive: true });
    // A writer that was interrupted, or is writing right now: hidden, suffixed .dollar-duty-tmp, and so never read as a device.
    writeFileSync(join(root, DEVICES, '.4242-1a2b3c4d.dollar-duty-tmp'), 'half a device file');
    // Any other file the folder happens to hold is listed as it is: the storage hides its own temp files, not every dotfile.
    writeFileSync(join(root, DEVICES, '.DS_Store'), 'not ours');
    await io.write(inBudget(DEVICES, 'A.ydevice'), 'A');
    expect(existsSync(join(root, DEVICES, '.4242-1a2b3c4d.dollar-duty-tmp'))).toBe(true);
    expect((await io.list(DEVICES)).sort()).toEqual(['.DS_Store', 'A.ydevice']);
    expect((await io.entries(DEVICES)).map((e) => e.name).sort()).toEqual(['.DS_Store', 'A.ydevice']);
  });

  it('refuses a path that would climb out of the folder, and writes nothing there', async () => {
    await expect(io.write('/../escape.txt', 'x')).rejects.toThrow(/outside the budget folder/);
    await expect(io.write('/YNAB/../../escape.txt', 'x')).rejects.toThrow(/outside the budget folder/);
    await expect(io.create('/../escape.txt', 'x')).rejects.toThrow(/outside the budget folder/);
    await expect(io.list('/..')).rejects.toThrow(/outside the budget folder/);
    expect(existsSync(join(work, 'escape.txt'))).toBe(false);
  });

  it('leaves no temp file behind when a write succeeds', async () => {
    await io.write(inBudget(DEVICES, 'C.ydevice'), 'mine');
    expect(readdirSync(join(root, DEVICES))).toEqual(['C.ydevice']);
  });

  it('leaves no temp file behind when a write throws, because the folder cannot be written', async () => {
    const folder = join(root, DEVICES);
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o500);
    try {
      await expect(io.write(inBudget(DEVICES, 'C.ydevice'), 'mine')).rejects.toMatchObject({ kind: 'transport' });
    } finally {
      // Back, or the test's own cleanup could not remove the folder.
      chmodSync(folder, 0o700);
    }
    expect(tempFiles(folder)).toEqual([]);
  });

  it('leaves no temp file behind when a write throws because a folder is in the way', async () => {
    mkdirSync(join(root, DEVICES, 'blocked'), { recursive: true });
    await expect(io.write(inBudget(DEVICES, 'blocked'), 'mine')).rejects.toThrow();
    expect(readdirSync(join(root, DEVICES))).toEqual(['blocked']);
  });

  it('has one winner per path when two processes create the same 50 at once', { timeout: 60_000 }, async () => {
    // Promises in one process take turns on link(); two processes ask the file system at the same moment. This is the
    // guarantee the whole storage rests on (exchange.ts registers a device with `create`), so it is proven across processes.
    const reporters = ['first', 'second'].map((writer) => ({ writer, file: join(work, `${writer}.json`) }));
    const children = reporters.map(({ writer, file }) => writerChild(root, writer, file));
    try {
      await Promise.all(children.map(ready));
      // The callback keeps a closed channel from being an unhandled 'error' event.
      for (const child of children) child.send('go', () => undefined);
      await Promise.all(children.map(exited));
      const reported = reporters.map(({ writer, file }) => ({
        writer,
        ...(JSON.parse(readFileSync(file, 'utf8')) as Report),
      }));

      // Every path has exactly one winner, and the file holds that winner's content.
      const winners = new Map<number, string>();
      for (const { writer, won } of reported) for (const path of won) winners.set(path, writer);
      expect(winners.size).toBe(RACE_PATHS);
      for (let i = 0; i < RACE_PATHS; i++) {
        const winner = winners.get(i);
        expect(winner, `path ${i} was created by no one`).toBeDefined();
        expect(readFileSync(join(root, 'YNAB', 'Race~1.ynab4', 'data1~X', 'devices', `${i}.ydevice`), 'utf8')).toBe(
          `${winner}:${i}`,
        );
      }
      // The two writers' successes add up to the 50 paths, so no path was won by both.
      expect(reported.reduce((n, r) => n + r.won.length, 0)).toBe(RACE_PATHS);
      for (const { failed } of reported) for (const loser of failed) expect(loser.kind).toBe('conflict');
    } finally {
      for (const child of children) if (child.exitCode === null) child.kill();
    }
  });
});

interface Report {
  /** The indexes of the paths this writer created. */
  won: number[];
  /** The paths it lost, and why. */
  failed: { i: number; kind?: string }[];
}

/**
 * A writer process for the race: `test/support/local-create-child.ts` through vite-node, the way `npm run duty` runs the
 * app. Plain node could not import it, because the app's imports have no file extensions, which only a bundler resolves.
 */
function writerChild(root: string, writer: string, result: string): ChildProcess {
  const viteNode = createRequire(import.meta.url).resolve('vite-node/vite-node.mjs');
  return fork(viteNode, [join(__dirname, '..', 'support', 'local-create-child.ts')], {
    cwd: join(__dirname, '..', '..'),
    execPath: process.execPath,
    execArgv: [],
    env: {
      ...process.env,
      DOLLAR_DUTY_CREATE_ROOT: root,
      DOLLAR_DUTY_CREATE_WRITER: writer,
      DOLLAR_DUTY_CREATE_COUNT: String(RACE_PATHS),
      DOLLAR_DUTY_CREATE_RESULT: result,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
}

/** Resolves when the writer has loaded the adapter and is waiting for the go-ahead. */
function ready(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('message', () => resolve());
    child.once('exit', (code) => reject(new Error(`a writer exited (${code}) before it was ready`)));
    child.once('error', reject);
  });
}

/** Resolves when the writer has reported its wins and exited; rejects with what it printed when it fails. */
function exited(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let printed = '';
    child.stdout?.on('data', (d) => {
      printed += String(d);
    });
    child.stderr?.on('data', (d) => {
      printed += String(d);
    });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`a writer exited (${code}):\n${printed}`)),
    );
  });
}
