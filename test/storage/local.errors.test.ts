// What a file system refusal becomes for the engine: which StoreFailure kind each error is (src/engine/sync/io.ts), because the
// kind is what the person reads (engine/words/problem.ts). A disk that is full, a folder that cannot be written, and a folder
// with no hard links cannot be arranged on a real test machine, so the adapter's own calls are made to fail with the codes those
// file systems give; each test then checks the kind the adapter reports.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localFolder } from '../../src/adapters/local';
import type { BrowseIO, StoreFailure } from '../../src/engine/sync';

type Fs = typeof import('node:fs/promises');

/** Which call fails next, and with what code. Anything else behaves as the real file system does. */
const failing = vi.hoisted(() => ({ call: undefined as keyof Fs | undefined, code: undefined as string | undefined }));

vi.mock('node:fs/promises', async (original) => {
  const real = await original<Fs>();
  const guarded = <K extends keyof Fs>(name: K): Fs[K] =>
    (async (...args: unknown[]) => {
      if (failing.call === name) throw Object.assign(new Error(`${String(name)} failed`), { code: failing.code });
      return await (real[name] as (...a: unknown[]) => unknown)(...args);
    }) as unknown as Fs[K];
  // Only the calls the adapter makes, so the whole of src still sees a working file system in this file.
  return {
    ...real,
    open: guarded('open'),
    link: guarded('link'),
    readdir: guarded('readdir'),
    readFile: guarded('readFile'),
  };
});

describe('a file system that refuses', () => {
  let root: string;
  let io: BrowseIO;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'dollar-duty-local-errors-'));
    io = localFolder(root);
  });
  afterEach(() => {
    failing.call = undefined;
    failing.code = undefined;
    rmSync(root, { recursive: true, force: true });
  });

  /** The StoreFailure `promise` rejects with. */
  const failure = async (promise: Promise<unknown>): Promise<StoreFailure> =>
    (await promise.then(
      () => expect.fail('it resolved, and must not have'),
      (e: unknown) => e,
    )) as StoreFailure;

  it('is no space when the disk is full, whichever call found it', async () => {
    for (const code of ['ENOSPC', 'EDQUOT']) {
      failing.call = 'open';
      failing.code = code;
      expect((await failure(io.write('/YNAB/Budget~1.ynab4/Budget.ymeta', 'x'))).kind).toBe('no-space');
    }
  });

  it('is transport when the folder cannot be written or read: there is no better kind', async () => {
    for (const [call, code] of [
      ['open', 'EACCES'],
      ['open', 'EROFS'],
      ['readFile', 'EPERM'],
      ['readdir', 'EACCES'],
    ] as const) {
      failing.call = call;
      failing.code = code;
      const what =
        call === 'readdir' ? io.list('/YNAB') : call === 'readFile' ? io.read('/YNAB/x') : io.write('/YNAB/x', 'x');
      expect((await failure(what)).kind).toBe('transport');
    }
  });

  it('refuses a create where the folder cannot make a hard link, instead of checking and then writing', async () => {
    for (const code of ['EPERM', 'ENOTSUP', 'EOPNOTSUPP']) {
      failing.call = 'link';
      failing.code = code;
      const failed = await failure(io.create('/YNAB/Budget~1.ynab4/data1~X/devices/C.ydevice', 'mine'));
      expect(failed.kind).toBe('transport');
      expect(failed.detail).toContain('hard link');
    }
  });

  it('keeps the code in the words for anything else', async () => {
    failing.call = 'readFile';
    failing.code = 'EIO';
    const failed = await failure(io.read('/YNAB/Budget~1.ynab4/Budget.ymeta'));
    expect(failed.kind).toBe('transport');
    expect(failed.detail).toContain('EIO');
  });
});
