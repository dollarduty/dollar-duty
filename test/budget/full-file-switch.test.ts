// This browser's own Budget.yfull as it syncs (src/engine/budget/session/send.ts): on unless the host turns it off;
// on, a backup first, the full file in the sync after, and then at most one every ten minutes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { type MemoryIO, openFolder, SNAPSHOT_EVERY_MS } from '../../src/engine/sync';
import { CLEANUP } from '../../src/engine/sync/snapshot';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { GROCERIES, sampleBudget } from '../support/sample-budget';

const draft = (memo: string) => ({
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo,
  cleared: false,
  flag: null,
});
/** Full files in the folder that are not desktop's, and the backups. */
const ours = (io: MemoryIO) =>
  [...io.files.keys()].filter((k) => k.endsWith('/Budget.yfull') && !k.startsWith(DESKTOP));
const backups = (io: MemoryIO) => [...io.files.keys()].filter((k) => k.endsWith('.y4backup'));

async function opened(fullFiles: boolean | undefined) {
  const io = sampleBudget();
  const origin = new Origin(io);
  const budget = createBudget({ ...origin.tab(), ...(fullFiles !== undefined && { fullFiles: () => fullFiles }) });
  budget.open(BUDGET);
  await budget.sync();
  return { io, origin, budget };
}

describe('this browser’s own full file', () => {
  it('is not written where the host turns it off', async () => {
    const fullFiles = false;
    const { io, budget, origin } = await opened(fullFiles);
    budget.change({ add: draft('milk') });
    await budget.sync();
    origin.now += SNAPSHOT_EVERY_MS;
    await budget.sync();
    expect(ours(io)).toEqual([]);
  });

  it.each([undefined, true])(
    'comes after a backup of the budget, in the sync after it, and desktop then loads from it (%s)',
    async (fullFiles) => {
      const { io, budget } = await opened(fullFiles);
      // The first sync backed up and wrote no full file.
      expect(backups(io)).toHaveLength(1);
      expect(ours(io)).toEqual([]);
      budget.change({ add: draft('milk') });
      await budget.sync();
      expect(ours(io)).toHaveLength(1);
      const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
      expect(desktop).toMatchObject({ opens: true, snapshotDevice: '0', diffsImported: 0 });
      expect([...desktop.entities.values()].some((e) => e.memo === 'milk')).toBe(true);
    },
  );

  it('is written again only once ten minutes have passed', async () => {
    const { io, budget, origin } = await opened(true);
    await budget.sync();
    const [path] = ours(io);
    const first = io.files.get(path);
    budget.change({ add: draft('bread') });
    origin.now += SNAPSHOT_EVERY_MS - 1;
    await budget.sync();
    expect(io.files.get(path)).toBe(first);
    origin.now += 1;
    await budget.sync();
    expect(io.files.get(path)).not.toBe(first);
    expect(JSON.parse(io.files.get(path) ?? '{}').transactions.some((t: { memo?: string }) => t.memo === 'bread')).toBe(
      true,
    );
    expect(ours(io)).toHaveLength(1);
  });

  it('waits for the backup: none is made while the folder refuses it, and no full file is written', async () => {
    const io = sampleBudget();
    const createBytes = io.createBytes.bind(io);
    let refuse = true;
    io.createBytes = async (p, c) => {
      if (refuse) throw new Error('no space');
      await createBytes(p, c);
    };
    const origin = new Origin(io);
    const budget = createBudget({ ...origin.tab(), fullFiles: () => true });
    budget.open(BUDGET);
    await budget.sync();
    await budget.sync();
    expect([backups(io), ours(io)]).toEqual([[], []]);
    refuse = false;
    await budget.sync();
    expect(backups(io)).toHaveLength(1);
    expect(ours(io)).toEqual([]);
    await budget.sync();
    expect(ours(io)).toHaveLength(1);
  });

  describe('and the clean-up of old diffs after it', () => {
    const diffs = (io: MemoryIO) => [...io.files.keys()].filter((k) => k.endsWith('.ydiff'));
    /**
     * A budget opened with full files on: the first sync backs up, then every diff is made old and desktop's device long
     * unseen, then the sync that writes the first full file. The threshold is low enough for the sample's few diffs.
     */
    async function opened(cleanUpDiffs: boolean | undefined) {
      const io = sampleBudget();
      const origin = new Origin(io);
      const budget = createBudget({
        ...origin.tab(),
        fullFiles: () => true,
        ...(cleanUpDiffs !== undefined && { cleanUpDiffs: () => cleanUpDiffs }),
      });
      budget.open(BUDGET);
      await budget.sync();
      // Nothing holds a diff back: every one is old, and desktop's device not seen for longer than the clean-up waits.
      const age = () => {
        for (const p of diffs(io))
          io.modified.set(p, new Date(origin.now - (CLEANUP.oldDiffDays + 1) * 86_400_000).toISOString());
        for (const p of io.files.keys())
          if (p.endsWith('/devices/A.ydevice'))
            io.modified.set(p, new Date(origin.now - (CLEANUP.recentDeviceDays + 1) * 86_400_000).toISOString());
      };
      age();
      const before = diffs(io);
      budget.change({ add: draft('milk') });
      await budget.sync();
      expect(ours(io)).toHaveLength(1);
      return { io, origin, budget, age, before };
    }
    const minDiffs = CLEANUP.minDiffs;
    beforeEach(() => {
      CLEANUP.minDiffs = 1;
    });
    afterEach(() => {
      CLEANUP.minDiffs = minDiffs;
    });

    it('is off unless the host turns it on', async () => {
      const { io, before } = await opened(undefined);
      expect(before.length).toBeGreaterThan(0);
      expect(before.every((p) => io.files.has(p))).toBe(true);
    });

    const archives = (io: MemoryIO) => [...io.files.keys()].filter((k) => /\/OldDiffs_[^/]*\.zip$/.test(k));
    const has = async (io: MemoryIO, memos: string[]) => {
      const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
      return desktop.opens && memos.every((m) => [...desktop.entities.values()].some((e) => e.memo === m));
    };

    it('turned on, archives and deletes old diffs once the full file has outlived a sync, then waits a day', async () => {
      const { io, origin, budget, age, before } = await opened(true);
      // The sync that wrote the file deletes nothing; the next one that finds it there, ten minutes on, does.
      expect(before.every((p) => io.files.has(p))).toBe(true);
      origin.now += SNAPSHOT_EVERY_MS;
      await budget.sync();
      expect(before.filter((p) => !io.files.has(p)).length).toBeGreaterThan(0);
      expect(archives(io)).toHaveLength(1);
      // Within the day, a full file again but no clean-up: the milk diff, old by now, stays.
      age();
      const left = diffs(io);
      origin.now += SNAPSHOT_EVERY_MS;
      budget.change({ add: draft('eggs') });
      await budget.sync();
      origin.now += SNAPSHOT_EVERY_MS;
      await budget.sync();
      expect(left.every((p) => io.files.has(p))).toBe(true);
      age();
      origin.now += 86_400_000;
      budget.change({ add: draft('tea') });
      await budget.sync();
      origin.now += SNAPSHOT_EVERY_MS;
      await budget.sync();
      expect(left.filter((p) => !io.files.has(p)).length).toBeGreaterThan(0);
      expect(archives(io)).toHaveLength(2);
      expect(await has(io, ['milk', 'eggs', 'tea'])).toBe(true);
    });

    it('with the full file lost afterwards, the next sync puts the diffs back and writes the file again', async () => {
      const { io, origin, budget, before } = await opened(true);
      origin.now += SNAPSHOT_EVERY_MS;
      await budget.sync();
      const gone = before.filter((p) => !io.files.has(p));
      expect(gone.length).toBeGreaterThan(0);
      const [full] = ours(io);
      io.files.delete(full);
      // Desktop alone now misses the milk, or cannot open the budget: its diff is gone, and so is the only full file that held it.
      expect(await has(io, ['milk'])).toBe(false);
      origin.now += SNAPSHOT_EVERY_MS;
      await budget.sync();
      expect(gone.every((p) => io.files.has(p))).toBe(true);
      expect(ours(io)).toEqual([full]);
      expect(await has(io, ['milk'])).toBe(true);
      io.files.delete(full);
      expect(await has(io, ['milk'])).toBe(true);
    });
  });
});
