// A sync can be cut off after this phone's diff reached Dropbox but before the phone heard back (the device
// file write fails, the answer is lost, the app is put away). The next sync must not send the same change a
// second time on top of what desktop did with it meanwhile: that would quietly undo desktop's edit.
import { describe, expect, it, vi } from 'vitest';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { exchange, type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { listen } from '../support/receipts';
import { DINING, desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';
import { FlakyIO } from '../sync/sim';

const phoneDiffs = (io: MemoryIO) =>
  [...io.files].filter(([k]) => k.endsWith('.ydiff') && !k.startsWith(DESKTOP)).map(([, c]) => JSON.parse(c));

/** Desktop imports what the phone published and then writes `patch` over the entity the phone wrote. */
function desktopEdits(io: MemoryIO, entityId: string, patch: Record<string, unknown>) {
  const mine = phoneDiffs(io);
  const item = mine
    .flatMap((d) => d.items)
    .filter((i: { entityId: string }) => i.entityId === entityId)
    .pop();
  const top = mine
    .map((d) =>
      String(d.endVersion)
        .split(',')
        .find((x: string) => x.startsWith('0-')),
    )
    .sort()
    .pop();
  const v = desktopVersion();
  io.files.set(
    `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
    JSON.stringify({
      shortDeviceId: 'A',
      startVersion: `${top},A-${v}`,
      endVersion: `${top},A-${v + 1}`,
      items: [{ ...item, entityVersion: `A-${v + 1}`, ...patch }],
    }),
  );
}

const isDeviceFile = (p: string) => p.includes('/devices/');
const isMyDiff = (p: string) => p.endsWith('.ydiff') && !p.startsWith(DESKTOP);

/** Makes a change and syncs it with the write `where` says cut off, `when` it is attempted. */
async function cutAfterUpload(
  change: (budget: Budget) => void,
  cut: { where: (path: string) => boolean; when: 'before' | 'after' } = { where: isDeviceFile, when: 'before' },
  { registered = true } = {},
) {
  const io = sampleBudget();
  const flaky = new FlakyIO(io);
  const origin = new Origin(flaky as unknown as MemoryIO);
  // Not registered yet, but the budget is on the phone already (kept from before, say), so it can be changed.
  if (!registered)
    origin.cache.set(BUDGET, [
      ...(
        await exchange(
          sampleBudget(),
          BUDGET,
          { deviceGUID: null, newDeviceGUID: crypto.randomUUID().toUpperCase(), friendlyName: 'elsewhere' },
          () => undefined,
          Date.now,
        )
      ).entities.values(),
    ]);
  const budget = createBudget(origin.tab());
  if (registered) {
    budget.open(BUDGET);
    await budget.sync();
  } else {
    origin.online = false;
    budget.open(BUDGET);
    await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
    origin.online = true;
  }
  change(budget);
  // By default the diff goes up and the device file after it does not, so the phone never learns the change arrived.
  flaky.cutNext(cut.where, cut.when);
  await budget.sync();
  expect(budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'failed', reason: 'network lost' } });
  return { io, budget, flaky, origin };
}

/** Every live entity of a type desktop loads from the folder with `field` set to `value`. */
async function onDesktop(io: MemoryIO, type: string, field: string, value: unknown) {
  return [...(await openFolder(io, BUDGET, { as: 'desktop' })).entities.values()].filter(
    (e) => !e.isTombstone && e.entityType === type && e[field] === value,
  );
}

const coffee = {
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-15',
  amount: -50,
  payee: { id: null, name: 'Corner Cafe' },
  categoryId: DINING,
  memo: 'coffee',
  cleared: false,
  flag: null,
};

describe('a change sent again after a sync was cut off', () => {
  it('leaves alone what desktop wrote over a transaction edit meanwhile', async () => {
    const { io, budget } = await cutAfterUpload((b) => b.change({ edit: 'T2', set: { memo: 'phone' } }));
    desktopEdits(io, 'T2', { memo: 'desktop' });
    await budget.sync();
    expect(budget.view().status.kind).toBe('ok');
    expect(
      budget
        .view()
        .accounts.find((a) => a.id === 'CHK')!
        .transactions.find((t) => t.id === 'T2')!.memo,
    ).toBe('desktop');
  });

  it('leaves alone a budgeted amount desktop set meanwhile', async () => {
    const { io, budget } = await cutAfterUpload((b) =>
      b.change({ budget: 80, month: '2026-10', categoryId: GROCERIES }),
    );
    desktopEdits(io, `MCB/2026-10/${GROCERIES}`, { budgeted: 95 });
    await budget.sync();
    expect(budget.view().months.find((m) => m.month === '2026-10')!.categories[GROCERIES][0]).toBe(95);
  });

  it('leaves alone a note desktop rewrote meanwhile', async () => {
    const { io, budget } = await cutAfterUpload((b) => b.change({ note: 'phone', month: '2026-10', categoryId: null }));
    desktopEdits(io, 'MB/2026-10', { note: 'desktop' });
    await budget.sync();
    expect(budget.view().months.find((m) => m.month === '2026-10')!.note).toBe('desktop');
  });

  it('writes a transaction and its new payee once, whichever write was cut off', async () => {
    for (const cut of [
      { where: isDeviceFile, when: 'before' as const },
      { where: isMyDiff, when: 'after' as const },
      { where: isMyDiff, when: 'before' as const },
    ]) {
      const { io, budget } = await cutAfterUpload((b) => b.change({ add: coffee }), cut);
      await budget.sync();
      expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
      expect(await onDesktop(io, 'transaction', 'memo', 'coffee')).toHaveLength(1);
      expect(await onDesktop(io, 'payee', 'name', 'Corner Cafe')).toHaveLength(1);
    }
  });

  it('writes both sides of a transfer once, and each transfer payee once', async () => {
    const { io, budget } = await cutAfterUpload((b) =>
      b.change({ add: { ...coffee, transferAccountId: 'VISA', memo: 'card bill' } }),
    );
    await budget.sync();
    expect(await onDesktop(io, 'transaction', 'memo', 'card bill')).toHaveLength(2);
    expect(await onDesktop(io, 'payee', 'targetAccountId', 'VISA')).toHaveLength(1);
    expect(await onDesktop(io, 'payee', 'targetAccountId', 'CHK')).toHaveLength(1);
  });

  it('does not bring back a transaction desktop deleted meanwhile', async () => {
    const { io, budget } = await cutAfterUpload((b) => b.change({ add: coffee }));
    const [sent] = await onDesktop(io, 'transaction', 'memo', 'coffee');
    desktopEdits(io, sent.entityId, { isTombstone: true });
    await budget.sync();
    expect(await onDesktop(io, 'transaction', 'memo', 'coffee')).toHaveLength(0);
  });

  it('creates a payee named in an edit once', async () => {
    const { io, budget } = await cutAfterUpload((b) =>
      b.change({ edit: 'T2', set: { payee: { id: null, name: 'New Grocer' } } }),
    );
    await budget.sync();
    const payees = await onDesktop(io, 'payee', 'name', 'New Grocer');
    expect(payees).toHaveLength(1);
    expect((await onDesktop(io, 'transaction', 'entityId', 'T2'))[0].payeeId).toBe(payees[0].entityId);
  });

  it('writes the transaction once when the very first sync is cut off after the diff', async () => {
    // Registration is the first device-file write; cut the one after the diff. The phone never hears back.
    let deviceFileWrites = 0;
    const { io, budget } = await cutAfterUpload(
      (b) => b.change({ add: coffee }),
      { where: (p) => isDeviceFile(p) && ++deviceFileWrites === 2, when: 'before' },
      { registered: false },
    );
    await budget.sync();
    expect(await onDesktop(io, 'transaction', 'memo', 'coffee')).toHaveLength(1);
    expect(await onDesktop(io, 'payee', 'name', 'Corner Cafe')).toHaveLength(1);
  });

  it('deletes a transaction deleted on the phone while its cut-off upload was in doubt (it had arrived)', async () => {
    const { io, budget } = await cutAfterUpload((b) => b.change({ add: coffee }));
    // The phone never heard back, so the transaction still shows as waiting; the person deletes it.
    const row = budget.view().unsent.find((t) => t.memo === 'coffee')!;
    const receipts = listen(budget);
    budget.change({ remove: row.id });
    expect(receipts.last()).toEqual({ kind: 'recorded', done: 'transaction-deleted', entry: expect.any(String) });
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(await onDesktop(io, 'transaction', 'memo', 'coffee')).toHaveLength(0);
  });
});

describe('what the screens show when the sync after a cut-off one fails too', () => {
  /** The next sync finds the first change arrived, and its own upload is cut off as the first was. */
  async function cutAgain(first: (b: Budget) => void, second: (b: Budget) => void) {
    const at = await cutAfterUpload(first);
    second(at.budget);
    at.flaky.cutNext(isDeviceFile, 'before');
    await at.budget.sync();
    expect(at.budget.view().status).toMatchObject({ kind: 'error', problem: { reason: 'network lost' } });
    /** The budget as the app shows it when it is opened again, offline. */
    const reopened = async () => {
      at.origin.online = false;
      const again = createBudget(at.origin.tab());
      again.open(BUDGET);
      await vi.waitFor(() => expect(again.view().loaded).toBe(true));
      return again;
    };
    return { ...at, reopened };
  }
  const memos = (b: Budget, memo: string) =>
    b
      .opened()
      .search('all', '')
      .rows.filter((r) => r.memo === memo);

  it('is a deleted transaction brought back once, not beside the one that was deleted', async () => {
    const rows = (b: Budget) => b.opened().search('all', '').rows.length;
    let before = 0;
    const { budget, reopened } = await cutAgain(
      (b) => {
        before = rows(b);
        b.change({ remove: 'T2' });
      },
      (b) => b.undoOrRedo(b.view().history[0].id),
    );
    expect(rows(budget)).toBe(before);
    expect(rows(await reopened())).toBe(before);
    await budget.sync();
    expect(rows(budget)).toBe(before);
  });

  it('is the edit that arrived, and money moved counted once', async () => {
    const groceries = (b: Budget) => b.view().months.find((m) => m.month === '2026-10')?.categories[GROCERIES][0] ?? 0;
    let before = 0;
    const move = (b: Budget) => b.change({ move: 10, month: '2026-10', from: DINING, to: GROCERIES });
    const { budget, reopened } = await cutAgain(
      (b) => {
        before = groceries(b);
        b.change({ edit: 'T2', set: { memo: 'arrived' } });
        move(b);
      },
      (b) => void move(b),
    );
    for (const b of [budget, await reopened()]) {
      expect(memos(b, 'arrived')).toHaveLength(1);
      expect(groceries(b)).toBe(before + 20);
    }
  });
});
