// The promises src/engine/sync/io.ts makes, as tests: what any storage of a budget folder must keep. The two storages that
// exist run this suite — Dropbox through test/support/fake-dropbox.ts (test/storage/dropbox.contract.test.ts) and a folder on
// this computer (test/storage/local.contract.test.ts) — so the suite, not either adapter, is what a third storage is held to.
//
// `root` is the folder on disk behind the storage, for a test that has to plant a file in it or read one back without the
// storage in the way. The storage promises nothing about it: only the adapter's own tests may look at it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type BrowseIO, join, StoreFailure } from '../../src/engine/sync';

/** The budget the sync code's real paths are built for. */
const BUDGET = '/YNAB/Two~D293CE43.ynab4';
const DATA = join(BUDGET, 'data1~D830554C');
const DEVICES = join(DATA, 'devices');

export interface Contracted {
  /** The storage under test. */
  io: BrowseIO;
  /** The folder on disk behind it. */
  root: string;
  /** Removes what the storage kept; called after each test. */
  cleanup(): void;
}

/** Any BrowseIO over a fresh, empty folder. */
export type MakeStorage = () => Promise<Contracted>;

/** The failure `promise` rejects with, or a failure of the test when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => expect.fail('it resolved, and must not have'),
    (e: unknown) => e,
  );
}

/** The `conflict` a store refuses an existing file with. */
function expectConflict(e: unknown): void {
  expect(e).toBeInstanceOf(StoreFailure);
  expect((e as StoreFailure).kind).toBe('conflict');
}

/** `entries` gives a file's `modified` as ISO 8601 (io.ts) or nothing. */
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Registers the contract for one storage, as `describe(name, …)`. Every test gets a fresh `make()` and its own cleanup. */
export function storageContract(name: string, make: MakeStorage): void {
  describe(name, () => {
    let storage: Contracted;
    beforeEach(async () => {
      storage = await make();
    });
    afterEach(() => storage.cleanup());

    describe('list', () => {
      it('is [] for a folder that does not exist', async () => {
        expect(await storage.io.list(join(BUDGET, 'no-such-folder'))).toEqual([]);
      });

      it('is the names directly inside, files and folders both, and nothing deeper', async () => {
        await storage.io.write(join(DEVICES, 'A.ydevice'), 'A');
        await storage.io.write(join(DEVICES, 'nested', 'B.ydevice'), 'B');
        expect((await storage.io.list(DEVICES)).sort()).toEqual(['A.ydevice', 'nested']);
      });
    });

    describe('entries', () => {
      it('is [] for a folder that does not exist', async () => {
        expect(await storage.io.entries(join(BUDGET, 'no-such-folder'))).toEqual([]);
      });

      it('says which entries are folders, dates each file as ISO 8601, and leaves a folder undated', async () => {
        await storage.io.write(join(DEVICES, 'A.ydevice'), 'A');
        await storage.io.write(join(DEVICES, 'nested', 'B.ydevice'), 'B');
        const entries = await storage.io.entries(DEVICES);
        const file = entries.find((e) => e.name === 'A.ydevice');
        const folder = entries.find((e) => e.name === 'nested');
        expect(entries).toHaveLength(2);
        expect(file).toMatchObject({ folder: false });
        expect(file?.modified).toMatch(ISO_8601);
        expect(folder).toEqual({ name: 'nested', folder: true });
      });
    });

    describe('read', () => {
      it('gives back exactly what was written, a ₹, an emoji and an empty string included', async () => {
        const text = 'Can I spend ₹400 on groceries? 🧾\nline two';
        await storage.io.write(join(DATA, 'text.txt'), text);
        await storage.io.write(join(DATA, 'empty.txt'), '');
        expect(await storage.io.read(join(DATA, 'text.txt'))).toBe(text);
        expect(await storage.io.read(join(DATA, 'empty.txt'))).toBe('');
      });

      it('rejects for a file that is not there', async () => {
        await expect(storage.io.read(join(DATA, 'missing.txt'))).rejects.toThrow();
      });
    });

    describe('write', () => {
      it('creates the file and any parent folder it needs', async () => {
        await storage.io.write(join(DATA, 'deep', 'inside', 'a.ydevice'), 'created');
        expect(await storage.io.read(join(DATA, 'deep', 'inside', 'a.ydevice'))).toBe('created');
        expect(await storage.io.list(join(DATA, 'deep'))).toEqual(['inside']);
      });

      it('replaces an existing file as a whole, leaving no tail of the longer one', async () => {
        const path = join(DEVICES, 'A.ydevice');
        await storage.io.write(path, 'a much longer device file');
        await storage.io.write(path, 'short');
        expect(await storage.io.read(path)).toBe('short');
      });
    });

    describe('create', () => {
      it('writes a new file and any parent folder it needs', async () => {
        await storage.io.create(join(DEVICES, 'C.ydevice'), 'mine');
        expect(await storage.io.read(join(DEVICES, 'C.ydevice'))).toBe('mine');
      });

      it('makes a new budget folder whose name has spaces, &, ( ) and ~, keeping \\r\\n as written', async () => {
        // Create New Budget (create-budget.ts): the folder is new, its name is the person's, and readme.txt is desktop's CRLF text.
        const budget = '/YNAB/Shop & Co (2)~1A2B3C4D.ynab4';
        await storage.io.create(join(budget, 'data1~5E6F7A8B', 'devices', 'A.ydevice'), 'A');
        await storage.io.create(join(budget, 'readme.txt'), '\r\nline one \r\nline two');
        expect(await storage.io.read(join(budget, 'readme.txt'))).toBe('\r\nline one \r\nline two');
        expect((await storage.io.entries('/YNAB')).map((e) => [e.name, e.folder])).toEqual([
          ['Shop & Co (2)~1A2B3C4D.ynab4', true],
        ]);
        expect((await storage.io.entries(budget)).map((e) => e.name).sort()).toEqual(['data1~5E6F7A8B', 'readme.txt']);
      });

      it('refuses a file that is already there with a conflict, and leaves it as it was', async () => {
        const path = join(DEVICES, 'C.ydevice');
        await storage.io.write(path, 'another device');
        expectConflict(await rejection(storage.io.create(path, 'mine')));
        expect(await storage.io.read(path)).toBe('another device');
      });

      it('has exactly one winner when many writers create one path at once', async () => {
        // The device letter is claimed this way (exchange.ts registers with `create`), so two devices must not both win.
        for (const letter of ['C', 'D', 'E']) {
          const path = join(DEVICES, `${letter}.ydevice`);
          const writers = Array.from({ length: 20 }, (_, i) => `${letter} written by ${i}`);
          const settled = await Promise.allSettled(writers.map((content) => storage.io.create(path, content)));
          const won = writers.filter((_, i) => settled[i].status === 'fulfilled');
          expect(won).toHaveLength(1);
          expect(await storage.io.read(path)).toBe(won[0]);
          for (const result of settled) if (result.status === 'rejected') expectConflict(result.reason);
        }
      });
    });

    describe('readBytes and createBytes', () => {
      it('round-trip arbitrary bytes, 0x00 and 0xFF included', async () => {
        const bytes = new Uint8Array([0x00, 0xff, 0x01, 0xfe, 0x00, 0x80, 0x0a, 0xff]);
        await storage.io.createBytes(join(DATA, 'Budget.y4backup'), bytes);
        expect([...(await storage.io.readBytes(join(DATA, 'Budget.y4backup')))]).toEqual([...bytes]);
      });

      it('createBytes refuses a file that is already there, as create does', async () => {
        const path = join(DATA, 'Budget.y4backup');
        await storage.io.write(path, 'a backup already made');
        expectConflict(await rejection(storage.io.createBytes(path, new Uint8Array([1, 2, 3]))));
        expect(await storage.io.read(path)).toBe('a backup already made');
      });
    });

    describe('remove', () => {
      it('deletes a file', async () => {
        const path = join(DATA, 'Budget.y4backup');
        await storage.io.write(path, 'old backup');
        await storage.io.remove(path);
        expect(await storage.io.list(DATA)).toEqual([]);
        await expect(storage.io.read(path)).rejects.toThrow();
      });

      it('resolves for a file that is already gone', async () => {
        await storage.io.remove(join(DATA, 'never-there.y4backup'));
      });
    });

    describe('moveFolder and removeFolder', () => {
      const RENAMED = '/YNAB/Home~D293CE43.ynab4';
      const plant = async () => {
        await storage.io.write(join(BUDGET, 'Budget.ymeta'), 'meta');
        await storage.io.write(join(DEVICES, 'A.ydevice'), 'device A');
      };

      it('moves a budget folder and everything in it to a new name', async () => {
        await plant();
        await storage.io.moveFolder(BUDGET, RENAMED);
        expect(await storage.io.list('/YNAB')).toEqual(['Home~D293CE43.ynab4']);
        expect(await storage.io.read(join(RENAMED, 'data1~D830554C/devices/A.ydevice'))).toBe('device A');
        await expect(storage.io.read(join(BUDGET, 'Budget.ymeta'))).rejects.toThrow();
      });

      it('refuses a name already taken, moving nothing', async () => {
        await plant();
        await storage.io.write(join(RENAMED, 'Budget.ymeta'), 'another budget');
        expectConflict(await rejection(storage.io.moveFolder(BUDGET, RENAMED)));
        expect(await storage.io.read(join(BUDGET, 'Budget.ymeta'))).toBe('meta');
        expect(await storage.io.read(join(RENAMED, 'Budget.ymeta'))).toBe('another budget');
      });

      it('deletes a budget folder and everything in it, and resolves for one already gone', async () => {
        await plant();
        await storage.io.write('/YNAB/Other~11111111.ynab4/Budget.ymeta', 'other');
        await storage.io.removeFolder(BUDGET);
        expect(await storage.io.list('/YNAB')).toEqual(['Other~11111111.ynab4']);
        await expect(storage.io.read(join(DEVICES, 'A.ydevice'))).rejects.toThrow();
        await storage.io.removeFolder(BUDGET);
      });
    });

    describe('paths', () => {
      it('takes the leading / and the join() paths the sync builds, as they are used there', async () => {
        // A device file at the path exchange.ts registers, and a diff in the folder publish.ts creates it in.
        await storage.io.write(join(DATA, 'devices', 'A.ydevice'), 'device A');
        await storage.io.create(join(DATA, '6E2F4C6A-0A55-4A0E-9C1C-3A6C8CB8D1F0', 'A-1_A-2.ydiff'), 'a diff');
        expect(await storage.io.read(join(DATA, 'devices', 'A.ydevice'))).toBe('device A');
        expect((await storage.io.list(DATA)).sort()).toEqual(['6E2F4C6A-0A55-4A0E-9C1C-3A6C8CB8D1F0', 'devices']);
        expect(await storage.io.read(`${DATA}/devices/A.ydevice`)).toBe('device A');
      });
    });
  });
}
