// A sync that could not see the whole budget must not publish, and must not say it synced. Two ways it can fail to
// see it: a download that fails (the phone then loaded an older device's snapshot, from before diffs desktop has since
// cleaned up), and a folder Dropbox is still filling (a diff arrived before the one it follows). Publishing from such
// a load reuses this device's version stamps, and desktop skips the reused diff as already known: a silent loss.
import { describe, expect, it } from 'vitest';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { type BrowseIO, type Entity, type MemoryIO, openFolder } from '../../src/engine/sync';
import { ACCOUNT, BUDGET, DATA, DESKTOP, loadFixture } from '../support/fixture';
import { Origin } from '../support/origin';
import { desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';

const add = (memo: string) => ({
  add: {
    accountId: ACCOUNT,
    transferAccountId: null,
    date: '2026-10-15',
    amount: -50,
    payee: { id: null, name: 'Cafe' },
    categoryId: null,
    memo,
    cleared: false,
    flag: null,
  },
});
const ROOT_LIST: Record<string, string> = {
  account: 'accounts',
  payee: 'payees',
  transaction: 'transactions',
  masterCategory: 'masterCategories',
  monthlyBudget: 'monthlyBudgets',
  scheduledTransaction: 'scheduledTransactions',
  accountMapping: 'accountMappings',
};
const onDesktop = async (io: MemoryIO) =>
  [...(await openFolder(io, BUDGET, { as: 'desktop' })).entities.values()]
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone)
    .map((e) => e.memo);

/** A folder whose next download of `path` fails, as a dropped connection does. */
function dropping(io: MemoryIO) {
  let drop: string | null = null;
  const folder: BrowseIO = {
    list: (p) => io.list(p),
    entries: (p) => io.entries(p),
    write: (p, c) => io.write(p, c),
    create: (p, c) => io.create(p, c),
    readBytes: (p) => io.readBytes(p),
    createBytes: (p, c) => io.createBytes(p, c),
    remove: (p) => io.remove(p),
    moveFolder: (f, t) => io.moveFolder(f, t),
    removeFolder: (p) => io.removeFolder(p),
    read: async (p) => {
      if (p === drop) {
        drop = null;
        throw new Error('network lost');
      }
      return io.read(p);
    },
  };
  return {
    folder,
    dropNext: (path: string) => {
      drop = path;
    },
  };
}

/** Desktop takes in everything in the folder and saves its full snapshot, as it does while running. */
async function desktopFullSaves(io: MemoryIO) {
  const desk = await openFolder(io, BUDGET, { as: 'desktop' });
  const knowledge = desk.knowledge.toString();
  const root: Record<string, unknown> = {
    budgetMetaData: [...desk.entities.values()].find((e) => e.entityType === 'budgetMetaData'),
    fileMetaData: { entityType: 'fileMetaData', budgetDataVersion: '4.2', currentKnowledge: knowledge },
  };
  for (const e of desk.entities.values())
    if (ROOT_LIST[e.entityType]) {
      root[ROOT_LIST[e.entityType]] ??= [];
      (root[ROOT_LIST[e.entityType]] as Entity[]).push(e);
    }
  io.files.set(`${DESKTOP}/Budget.yfull`, JSON.stringify(root));
  const device = JSON.parse(io.files.get(`${DATA}/devices/A.ydevice`)!);
  io.files.set(
    `${DATA}/devices/A.ydevice`,
    JSON.stringify({ ...device, knowledge, knowledgeInFullBudgetFile: knowledge }),
  );
  return knowledge;
}

async function phoneOn(folder: BrowseIO): Promise<Budget> {
  const budget = createBudget(new Origin(folder).tab());
  budget.open(BUDGET);
  await budget.sync();
  return budget;
}

describe('a sync that cannot see the whole budget', () => {
  it('publishes nothing when the best snapshot fails to download, and sends the entry once it can', async () => {
    const io = loadFixture();
    const oldSnapshot = io.files.get(`${DESKTOP}/Budget.yfull`)!;
    const net = dropping(io);
    const budget = await phoneOn(net.folder);
    budget.change(add('first'));
    await budget.sync();
    budget.change(add('second'));
    await budget.sync();
    const knowledge = await desktopFullSaves(io);
    // A second computer that syncs (it knows everything) but whose own snapshot is from long ago.
    const OLD = 'C0C0C0C0-0000-4000-8000-000000000000';
    const desktop = JSON.parse(io.files.get(`${DATA}/devices/A.ydevice`)!);
    io.files.set(`${DATA}/${OLD}/Budget.yfull`, oldSnapshot);
    io.files.set(
      `${DATA}/devices/C.ydevice`,
      JSON.stringify({
        ...desktop,
        deviceGUID: OLD,
        shortDeviceId: 'C',
        friendlyName: 'old laptop',
        knowledge,
        knowledgeInFullBudgetFile: 'A-67',
      }),
    );
    // Desktop's clean-up deletes diffs every recent device knows: here, the phone's own.
    for (const p of [...io.files.keys()]) if (p.endsWith('.ydiff') && !p.startsWith(DESKTOP)) io.files.delete(p);

    budget.change(add('third'));
    net.dropNext(`${DESKTOP}/Budget.yfull`);
    await budget.sync();
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'failed', reason: expect.stringMatching(/network lost/) },
    });
    expect(budget.view().waiting).toBe(1);
    expect([...io.files.keys()].filter((p) => p.endsWith('.ydiff') && !p.startsWith(DESKTOP))).toEqual([]);

    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(await onDesktop(io)).toEqual(expect.arrayContaining(['first', 'second', 'third']));
  });

  it('refuses to publish when the folder holds less than this device already knew', async () => {
    const io = loadFixture();
    const budget = await phoneOn(io);
    budget.change(add('first'));
    await budget.sync();
    // Every file that knew of the phone's change is gone (its diffs and its own full file), but its device file still says it saw it.
    for (const p of [...io.files.keys()])
      if (/\.ydiff$|\/Budget\.yfull$/.test(p) && !p.startsWith(DESKTOP)) io.files.delete(p);
    budget.change(add('second'));
    await budget.sync();
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'failed', reason: expect.stringMatching(/less than this device has already seen/) },
    });
    expect(budget.view().waiting).toBe(1);
    expect([...io.files.keys()].filter((p) => p.endsWith('.ydiff') && !p.startsWith(DESKTOP))).toEqual([]);
  });

  it("doesn't say it synced while a diff desktop wrote has not reached Dropbox yet, and catches up once it has", async () => {
    const io = sampleBudget();
    const budget = await phoneOn(io);
    const v = desktopVersion();
    const mcb = `MCB/2026-10/${GROCERIES}`;
    const diff = (from: number, to: number, budgeted: number) =>
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: `A-${from}`,
        endVersion: `A-${to}`,
        items: [
          {
            entityId: mcb,
            entityType: 'monthlyCategoryBudget',
            categoryId: GROCERIES,
            parentMonthlyBudgetId: 'MB/2026-10',
            budgeted,
            entityVersion: `A-${to}`,
            isTombstone: false,
          },
        ],
      });
    io.files.set(`${DESKTOP}/A-${v + 1}_A-${v + 2}.ydiff`, diff(v + 1, v + 2, 999));
    budget.change(add('waits'));
    await budget.sync();
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'failed', reason: expect.stringMatching(/still syncing/) },
    });
    expect(budget.view().waiting).toBe(1);

    io.files.set(`${DESKTOP}/A-${v}_A-${v + 1}.ydiff`, diff(v, v + 1, 600));
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(budget.view().months.find((m) => m.month === '2026-10')?.categories[GROCERIES]?.[0]).toBe(999);
  });
});
