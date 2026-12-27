// The budget as the screens use it (src/engine/budget/session/session.ts): one object per tab over the origin's storage,
// locks and the budget folder. Every test drives it only through its public interface.
import { runs } from '../support/runs';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { exchange, MemoryIO, openFolder, type SyncIO, withSyncLock } from '../../src/engine/sync';
import { BUDGET, DATA, DESKTOP, loadFixture } from '../support/fixture';
import { Origin } from '../support/origin';
import { DINING, desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';
import { FlakyIO } from '../sync/sim';
import { listen } from '../support/receipts';

const OTHER = '/YNAB/Other~11111111.ynab4';

afterEach(() => {
  vi.useRealTimers();
});

function setup(io: SyncIO & { entries?: unknown } = sampleBudget(), fullFiles?: boolean) {
  const origin = new Origin(io as MemoryIO);
  const budget = createBudget({ ...origin.tab(), ...(fullFiles !== undefined && { fullFiles: () => fullFiles }) });
  return { origin, budget, io: io as MemoryIO };
}

async function opened(io?: MemoryIO, fullFiles?: boolean) {
  const s = setup(io, fullFiles);
  s.budget.open(BUDGET);
  await s.budget.sync();
  return s;
}

const draft = (over: object = {}) => ({
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo: 'milk',
  cleared: false,
  flag: null,
  ...over,
});
const phoneItems = (io: MemoryIO) =>
  [...io.files]
    .filter(([k]) => k.endsWith('.ydiff') && !k.startsWith(DESKTOP))
    .flatMap(([, c]) => JSON.parse(c).items as Record<string, unknown>[]);
const desktopLoads = async (io: MemoryIO) =>
  [...(await openFolder(io, BUDGET, { as: 'desktop' })).entities.values()].filter((e) => !e.isTombstone);
/** What the screens say while offline, and while another tab syncs. */

describe('opening a budget', () => {
  it('shows nothing until it is loaded, then the budget, as a newly registered device', async () => {
    const { budget } = setup();
    expect(budget.view()).toMatchObject({ path: '', loaded: false, accounts: [], waiting: 0 });
    budget.open(BUDGET);
    expect(budget.view()).toMatchObject({ path: BUDGET, name: 'Test', loaded: false });
    await budget.sync();
    const v = budget.view();
    expect(v.loaded).toBe(true);
    expect(v.accounts.map((a) => a.name)).toContain('Checking');
    expect(v.device).toBe('0');
    expect(v.status).toEqual({ kind: 'ok', problem: null, lastSync: 1_700_000_000_000 });
    expect(v.devices).toMatchObject({
      used: 1,
      devices: [
        { letter: '0', kind: 'ours', thisBrowser: true },
        { letter: 'A', kind: 'desktop' },
      ],
    });
  });

  it('shows the budget kept from the last launch before it syncs, also offline', async () => {
    const { origin } = await opened();
    origin.online = false;
    const later = createBudget(origin.tab());
    await vi.waitFor(() => expect(later.view().loaded).toBe(true));
    expect(later.view()).toMatchObject({ path: BUDGET, device: '0' });
    await later.sync();
    expect(later.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'offline' },
      lastSync: 1_700_000_000_000,
    });
  });

  it('knows no devices before the first sync', () => {
    const { budget } = setup();
    budget.open(BUDGET);
    expect(budget.view().devices).toEqual({ used: 0, limit: 26, level: 'ok', devices: [] });
    expect(budget.view().device).toBe('');
  });
});

describe('changes', () => {
  it('a new transaction shows at once as waiting, then goes up once and is listed as sent', async () => {
    const { budget, io } = await opened();
    const receipts = listen(budget);
    budget.change({ add: draft() });
    expect(receipts.last()).toEqual({ kind: 'recorded', done: 'transaction-saved', entry: expect.any(String) });
    const entry = receipts.entry();
    const v = budget.view();
    expect(v.waiting).toBe(1);
    expect(v.unsent).toMatchObject([{ payee: 'Corner Shop', amount: -25, state: 'waiting' }]);
    expect(v.accounts.find((a) => a.id === 'CHK')!.transactions[0]).toMatchObject({ memo: 'milk', state: 'waiting' });
    expect(v.history[0]).toMatchObject({ id: entry, label: 'Added transaction: Corner Shop −$25.00', undone: false });
    expect(v.newTransactionAccount).toBe('CHK');
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, unsent: [], sent: [{ payee: 'Corner Shop', amount: -25 }] });
    expect(phoneItems(io).filter((i) => i.memo === 'milk')).toHaveLength(1);
  });

  it('names what it creates, its history entries and its device with the ids the environment gives', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    let n = 0;
    const newId = () => `0000000${++n}-0000-4000-8000-000000000000`;
    const budget = createBudget({ ...origin.tab(), newId });
    budget.open(BUDGET);
    await budget.sync();
    const receipts = listen(budget);
    budget.change({ add: draft() });
    await budget.sync();
    const ours = /^0000000\d-0000-4000-8000-000000000000$/;
    expect(phoneItems(io).find((i) => i.memo === 'milk')?.entityId).toMatch(ours);
    expect(receipts.entry()).toMatch(ours);
    const deviceFiles = [...io.files].filter(([k]) => k.endsWith('.ydevice')).map(([, c]) => JSON.parse(c).deviceGUID);
    expect(deviceFiles.filter((g) => ours.test(g))).toHaveLength(1);
  });

  it('says what each change did, with Undo', async () => {
    const { budget } = await opened();
    const t2 = () =>
      budget
        .view()
        .accounts.find((a) => a.id === 'CHK')!
        .transactions.find((t) => t.id === 'T2')!;
    const receipts = listen(budget);
    const said = (c: Change) => {
      budget.change(c);
      return receipts.last();
    };
    expect(said({ edit: t2().id, set: { cleared: true } })).toEqual({
      kind: 'recorded',
      done: 'marked-cleared',
      entry: expect.any(String),
    });
    expect(said({ edit: t2().id, set: { memo: 'weekly shop' } })).toEqual({
      kind: 'recorded',
      done: 'changes-saved',
      entry: expect.any(String),
    });
    expect(said({ budget: 80, month: '2026-10', categoryId: GROCERIES })).toEqual({
      kind: 'recorded',
      done: 'budgeted-changed',
      entry: expect.any(String),
    });
    expect(said({ move: 20, month: '2026-10', from: GROCERIES, to: DINING })).toEqual({
      kind: 'recorded',
      done: 'money-moved',
      entry: expect.any(String),
    });
    expect(said({ note: 'Diwali month', month: '2026-10', categoryId: null })).toEqual({
      kind: 'recorded',
      done: 'note-saved',
      entry: expect.any(String),
    });
    expect(said({ remove: t2().id })).toEqual({
      kind: 'recorded',
      done: 'transaction-deleted',
      entry: expect.any(String),
    });
    expect(budget.view().history.map((h) => h.label)).toEqual([
      'Deleted transaction −$350.00',
      'Note on 2026-10',
      'Moved $20.00 from Groceries to Restaurants',
      'Groceries: $50.00 to $80.00',
      'Edited transaction',
      'Cleared transaction',
    ]);
    const october = budget.view().months.find((m) => m.month === '2026-10')!;
    expect(october.categories[GROCERIES][0]).toBe(60);
    expect(october.categories[DINING][0]).toBe(20);
    expect(october.note).toBe('Diwali month');
  });

  it('changes nothing for an edit that changes nothing or something that is not there (splits with a transfer line: splits.test.ts)', async () => {
    const { budget } = await opened();
    const chk = () => budget.view().accounts.find((a) => a.id === 'CHK')!;
    const t2 = chk().transactions.find((t) => t.id === 'T2')!;
    const receipts = listen(budget);
    budget.change({ edit: t2.id, set: { memo: '', cleared: false, amount: -350 } });
    budget.change({ add: draft({ accountId: 'NOT-THERE' }) });
    expect(receipts.all).toEqual([]);
    expect(budget.view().waiting).toBe(0);
  });

  it('deleting a transaction that was not sent yet is undoing its add, so Undo brings it back', async () => {
    const { budget } = await opened();
    budget.change({ add: draft() });
    const waiting = budget.view().unsent[0];
    const receipts = listen(budget);
    budget.change({ remove: waiting.id });
    const removed = receipts.entry();
    expect(receipts.last()).toEqual({ kind: 'recorded', done: 'transaction-deleted', entry: removed });
    expect(budget.view().waiting).toBe(0);
    budget.undoOrRedo(removed);
    expect(receipts.last()).toEqual({ kind: 'redone', entry: removed });
    expect(budget.view().unsent).toHaveLength(1);
  });

  it('keeps the last account used for the next transaction, unless a default is set', async () => {
    const { budget, origin } = await opened();
    budget.change({ add: draft({ accountId: 'VISA' }) });
    expect(budget.view().newTransactionAccount).toBe('VISA');
    origin.choices.set({ defaultAccounts: { [BUDGET]: 'CHK' } });
    expect(budget.view().newTransactionAccount).toBe('CHK');
  });
});

describe('undo and redo', () => {
  it('undoes after the change went up, refuses what desktop changed since, and says so', async () => {
    const { budget, io } = await opened();
    const receipts = listen(budget);
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    const entry = receipts.entry();
    await budget.sync();
    budget.undoOrRedo(entry);
    expect(receipts.last()).toEqual({ kind: 'undone', entry });
    await budget.sync();
    expect(budget.view().months.find((m) => m.month === '2026-10')!.categories[GROCERIES][0]).toBe(50);
    budget.undoOrRedo(entry);
    expect(receipts.last()).toEqual({ kind: 'redone', entry });
    await budget.sync();

    // Desktop changes the amount; the phone's undo, made offline, must not overwrite it.
    const mcb = phoneItems(io)
      .filter((i) => i.entityId === `MCB/2026-10/${GROCERIES}`)
      .at(-1)!;
    const top = (await openFolder(io, BUDGET, { as: 'phone' })).devices
      .find((d) => d.letter === '0')!
      .knowledge!.toString();
    const b = /0-(\d+)/.exec(top)![1];
    io.files.set(
      `${DESKTOP}/0-${b},A-${desktopVersion()}_A-${desktopVersion() + 1}.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: `0-${b},A-${desktopVersion()}`,
        endVersion: `0-${b},A-${desktopVersion() + 1}`,
        items: [{ ...mcb, entityVersion: `A-${desktopVersion() + 1}`, budgeted: 7000 }],
      }),
    );
    const seen = receipts.all.length;
    budget.undoOrRedo(entry);
    await budget.sync();
    expect(receipts.all.slice(seen)).toEqual([
      { kind: 'undone', entry },
      { kind: 'desktop-changed', verb: 'undo', count: 1 },
    ]);
    expect(budget.view().months.find((m) => m.month === '2026-10')!.categories[GROCERIES][0]).toBe(7000);
    expect(budget.view().history[0]).toMatchObject({ blocked: 'Changed on desktop', undone: false });
    budget.undoOrRedo(entry);
    expect(receipts.last()).toEqual({ kind: 'refused', verb: 'undo' });
  });

  it('publishes each receipt as it is made, and nothing for an empty one', async () => {
    const { budget } = await opened();
    const receipts = listen(budget);
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    const entry = receipts.entry();
    budget.undoOrRedo(entry);
    budget.undoOrRedo('h99');
    expect(receipts.all).toEqual([
      { kind: 'recorded', done: 'budgeted-changed', entry },
      { kind: 'undone', entry },
    ]);
    receipts.stop();
    budget.undoOrRedo(entry);
    expect(receipts.all).toHaveLength(2);
  });

  it('does nothing for an entry it does not have', async () => {
    const { budget } = await opened();
    const receipts = listen(budget);
    budget.undoOrRedo('h99');
    expect(receipts.all).toEqual([]);
  });
});

describe('syncing', () => {
  it('offline: says so, and sends nothing', async () => {
    const { budget, origin, io } = await opened();
    origin.online = false;
    budget.change({ add: draft() });
    await budget.sync();
    expect(budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'offline' } });
    expect(budget.view().waiting).toBe(1);
    expect(phoneItems(io).some((i) => i.memo === 'milk')).toBe(false);
  });

  it('a sync cut off after the diff went up keeps the change, then sends it once', async () => {
    const io = sampleBudget();
    const flaky = new FlakyIO(io);
    const { budget } = setup(flaky as unknown as MemoryIO);
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ add: draft() });
    // The connection drops while the device file is written after the diff.
    flaky.cutNext((p) => p.includes('/devices/'), 'before');
    await budget.sync();
    expect(budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'failed', reason: 'network lost' } });
    expect(budget.view().waiting).toBe(1);
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
    expect(phoneItems(io).filter((i) => i.memo === 'milk')).toHaveLength(1);
  });

  it('is not ok while a change is still waiting after the sync gives up its rounds', async () => {
    const io = sampleBudget();
    // Every upload the sync writes, the person makes one more change, so there is always something waiting when
    // the sync has used its five rounds.
    let budget: Budget | null = null;
    let made = 0;
    const busy = {
      list: (p: string) => io.list(p),
      read: (p: string) => io.read(p),
      write: async (p: string, c: string) => {
        await io.write(p, c);
        changeAfter(p);
      },
      create: async (p: string, c: string) => {
        await io.create(p, c);
        changeAfter(p);
      },
    };
    const changeAfter = (p: string) => {
      if (budget && p.endsWith('.ydiff') && made < 12) budget.change({ add: draft({ memo: `n${made++}` }) });
    };
    const s = setup(busy as unknown as MemoryIO);
    budget = s.budget;
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ add: draft({ memo: 'first' }) });
    await budget.sync();
    expect(budget.view().waiting).toBeGreaterThan(0);
    expect(budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'still-waiting' } });
  });

  // A queued transaction carries its own id. Sent again after desktop edited it, it must leave the edit alone.
  it('resent after a cut-off, a transaction keeps what desktop changed in it meanwhile', async () => {
    const io = sampleBudget();
    const flaky = new FlakyIO(io);
    const { budget } = setup(flaky as unknown as MemoryIO);
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ add: draft({ memo: 'phone' }) });
    flaky.cutNext((p) => p.includes('/devices/'), 'before');
    await budget.sync();
    const [sent] = phoneItems(io).filter((i) => i.memo === 'phone');
    // Desktop picks up the phone's diff and changes the memo.
    const phoneDiff = [...io.files].find(([k]) => k.endsWith('.ydiff') && !k.startsWith(DESKTOP))!;
    const phoneTop = String(JSON.parse(phoneDiff[1]).endVersion)
      .split(',')
      .find((x: string) => x.startsWith('0-'));
    io.files.set(
      `${DESKTOP}/A-${desktopVersion()}_A-${desktopVersion() + 1}.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: `${phoneTop},A-${desktopVersion()}`,
        endVersion: `${phoneTop},A-${desktopVersion() + 1}`,
        items: [{ ...sent, entityVersion: `A-${desktopVersion() + 1}`, memo: 'desktop' }],
      }),
    );
    expect(budget.view().waiting).toBe(1);
    await budget.sync();
    expect(budget.view().waiting).toBe(0);
    expect(phoneItems(io).filter((i) => i.entityId === sent.entityId)).toHaveLength(1);
    expect(
      budget
        .view()
        .accounts.find((a) => a.id === 'CHK')!
        .transactions.find((t) => t.id === sent.entityId)!.memo,
    ).toBe('desktop');
  });

  it('starts by itself shortly after a change, and when the phone wakes with something waiting', async () => {
    vi.useFakeTimers();
    const { budget, origin, io } = await opened();
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    await vi.advanceTimersByTimeAsync(1500);
    expect(budget.view().waiting).toBe(0);
    expect(phoneItems(io).some((i) => i.entityId === `MCB/2026-10/${GROCERIES}`)).toBe(true);

    origin.online = false;
    budget.change({ note: 'later', month: '2026-10', categoryId: null });
    await vi.advanceTimersByTimeAsync(1500);
    expect(budget.view().waiting).toBe(1);
    origin.online = true;
    origin.wake('visible');
    await vi.advanceTimersByTimeAsync(10);
    await vi.waitFor(() => expect(budget.view().waiting).toBe(0));
  });

  it('sets aside a change desktop made impossible meanwhile, keeps it waiting, tells once, and sends the rest', async () => {
    const { budget, io } = await opened();
    budget.change({ add: draft({ accountId: 'VISA', memo: 'on the card' }) });
    budget.change({ add: draft() });
    // Before it goes up, desktop deletes the card account.
    const v = desktopVersion();
    io.files.set(
      `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: `A-${v}`,
        endVersion: `A-${v + 1}`,
        items: [
          {
            entityType: 'account',
            entityId: 'VISA',
            entityVersion: `A-${v + 1}`,
            accountName: 'Visa',
            isTombstone: true,
          },
        ],
      }),
    );
    const receipts = listen(budget);
    await budget.sync();
    await budget.sync();
    expect(receipts.all).toEqual([
      { kind: 'not-sent', label: 'Added transaction: Corner Shop −$25.00', reason: 'Account not found in the budget' },
    ]);
    expect(budget.view()).toMatchObject({ waiting: 1, unsent: [{ memo: 'on the card' }], status: { kind: 'ok' } });
    expect(phoneItems(io).filter((i) => i.memo === 'milk')).toHaveLength(1);
  });

  it('never sends an item from an earlier version: it is counted, for the person to discard, and nothing reaches YNAB4', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const old = (localId: string, date: string, memo: string) => ({
      localId,
      createdAt: 0,
      accountId: 'CHK',
      date,
      amount: -5,
      memo,
      payeeLabel: 'Old app',
      categoryLabel: '',
      accountLabel: 'Checking',
    });
    origin.data.set('dollar-duty.open', BUDGET);
    origin.data.set(
      `dollar-duty.phone:${BUDGET}`,
      JSON.stringify({
        queue: {
          transactions: [old('BAD', '20/10/2026', 'bad date'), old('OK', '2026-10-20', 'fine')],
          budgets: [],
          edits: [],
          notes: [],
        },
        history: { seq: 1, entries: [] },
      }),
    );
    const budget = createBudget(origin.tab());
    await budget.sync();
    expect(budget.view()).toMatchObject({ waiting: 0, earlierChanges: 2 });
    expect(phoneItems(io)).toEqual([]);
  });

  it('waits for another tab that is syncing, and says so', async () => {
    const { origin } = await opened();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    // Another tab is syncing when this one opens (and so syncs).
    void origin.locks.tab().request('dollar-duty-sync', () => held);
    const tab = createBudget(origin.tab());
    await vi.waitFor(() =>
      expect(tab.view().status).toMatchObject({ kind: 'waiting', problem: { kind: 'other-tab' } }),
    );
    release();
    await tab.sync();
    expect(tab.view().status.kind).toBe('ok');
  });

  it('refuses without the Web Locks API and writes nothing', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budget = createBudget({
      ...origin.tab(),
      exclusive: (fn, onWaiting) => withSyncLock('dollar-duty-sync', fn, { locks: undefined, onWaiting }),
    });
    budget.open(BUDGET);
    const before = io.snapshot();
    await budget.sync();
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'unsupported-browser', reason: expect.stringContaining('Web Locks') },
    });
    expect(io.snapshot()).toEqual(before);
  });
});

describe('two tabs', () => {
  it('a change in one tab shows in the other', async () => {
    const { origin, budget } = await opened();
    const other = createBudget(origin.tab());
    await vi.waitFor(() => expect(other.view().loaded).toBe(true));
    let told = 0;
    other.watch(() => told++);
    budget.change({ add: draft() });
    expect(told).toBeGreaterThan(0);
    expect(other.view().unsent).toHaveLength(1);
  });

  it('syncing at once from both publishes one history desktop loads in full', async () => {
    const { origin, io } = await opened();
    const tab1 = createBudget(origin.tab());
    const tab2 = createBudget(origin.tab());
    await vi.waitFor(() => expect(tab1.view().loaded && tab2.view().loaded).toBe(true));
    tab1.change({ add: draft({ memo: 'coffee' }) });
    tab2.change({ add: draft({ memo: 'tea' }) });
    await Promise.all([tab1.sync(), tab2.sync()]);
    const memos = (await desktopLoads(io))
      .filter((e) => e.entityType === 'transaction' && (e.memo === 'coffee' || e.memo === 'tea'))
      .map((e) => e.memo)
      .sort();
    expect(memos).toEqual(['coffee', 'tea']);
    expect(tab1.view().waiting).toBe(0);
    expect(tab2.view().waiting).toBe(0);
  });
});

describe('the keys the budget keeps', () => {
  it('names every key it writes as its own, so another tab wakes for each of them, and no other key', async () => {
    const { budget, origin } = await opened();
    budget.change({ add: draft() });
    await budget.sync();
    budget.change({ add: draft({ memo: 'still waiting' }) });
    expect(origin.data.size).toBeGreaterThan(3);
    // The layout the budget persists: a budget's open budget, its devices, the list of its records, and each record.
    const kept = /^(open|devices|phones|phone:.+)$/;
    for (const k of origin.data.keys()) expect(kept.test(k.slice('dollar-duty.'.length)), k).toBe(true);
  });

  it('writes back what a later version keeps in a budget’s record, since a tab of it can share this storage', async () => {
    const { budget, origin } = await opened();
    const at = `dollar-duty.phone:${BUDGET}`;
    const kept = JSON.parse(origin.data.get(at)!);
    origin.data.set(at, JSON.stringify({ ...kept, later: { receipt: 'R' } }));
    budget.change({ add: draft() });
    expect(JSON.parse(origin.data.get(at)!).later).toEqual({ receipt: 'R' });
    await budget.sync();
    const after = JSON.parse(origin.data.get(at)!);
    expect(after.later).toEqual({ receipt: 'R' });
    // The fields this version writes keep their order, so a record reads the same to every version.
    expect(Object.keys(after)).toEqual([
      'log',
      'told',
      'toldLosses',
      'lastAccountId',
      'lastSyncAt',
      'devices',
      'fullFile',
      'schedules',
      'later',
    ]);
  });

  it('removes what an earlier version left under its own names, and leaves every other key alone', () => {
    const origin = new Origin(sampleBudget());
    for (const k of ['queue', 'history', 'notes']) origin.data.set(`dollar-duty.${k}`, '[]');
    origin.data.set('dollar-duty.collapsed', '1');
    createBudget(origin.tab());
    expect([...origin.data.keys()]).not.toEqual(
      expect.arrayContaining(['dollar-duty.queue', 'dollar-duty.history', 'dollar-duty.notes']),
    );
    expect(origin.data.get('dollar-duty.collapsed')).toBe('1');
  });
});

describe('budgets and devices', () => {
  const two = () => {
    const io = loadFixture();
    loadFixture(io, OTHER);
    return io;
  };
  const letters = async (io: MemoryIO, path: string) =>
    (await openFolder(io, path, { as: 'phone' })).devices.map((d) => d.letter).sort();

  it('keeps one device per budget, so switching away and back never takes another letter (E1, E2)', async () => {
    const { budget, io } = setup(two());
    budget.open(BUDGET);
    await budget.sync();
    budget.open(OTHER);
    await budget.sync();
    budget.open(BUDGET);
    await budget.sync();
    expect(await letters(io, BUDGET)).toEqual(['0', 'A']);
    expect(await letters(io, OTHER)).toEqual(['0', 'A']);
  });

  it('reopening the same budget keeps its letter, and each budget shows only its own devices (E2, W1)', async () => {
    const { budget, io } = setup(two());
    budget.open(BUDGET);
    await budget.sync();
    budget.open(BUDGET);
    await budget.sync();
    expect(await letters(io, BUDGET)).toEqual(['0', 'A']);
    budget.open(OTHER);
    expect(budget.view().devices.used).toBe(0);
    expect(budget.view().device).toBe('');
  });

  it('keeps the changes waiting for a budget while another is open, and sends them when it is opened again', async () => {
    const { budget, io } = setup(two());
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ budget: 5, month: '2026-10', categoryId: GROCERIES });
    budget.open(OTHER);
    expect(budget.view().waiting).toBe(0);
    await budget.sync();
    budget.open(BUDGET);
    expect(budget.view().waiting).toBe(1);
    await budget.sync();
    expect(phoneItems(io).some((i) => String(i.entityId) === `MCB/2026-10/${GROCERIES}`)).toBe(true);
  });

  it('a remembered device the folder no longer has is replaced, writing nothing to the old data folder (E3)', async () => {
    const { budget, io } = await opened(loadFixture());
    const meta = JSON.parse(io.files.get(`${BUDGET}/Budget.ymeta`)!);
    const from = `${BUDGET}/${meta.relativeDataFolderName}`;
    const to = `${BUDGET}/data2~22222222`;
    for (const [k, v] of [...io.files])
      if (k.startsWith(`${DESKTOP}/`) || k === `${DATA}/devices/A.ydevice`) io.files.set(k.replace(from, to), v);
    io.files.set(`${BUDGET}/Budget.ymeta`, JSON.stringify({ ...meta, relativeDataFolderName: 'data2~22222222' }));
    const oldFolder = [...io.files].filter(([k]) => k.startsWith(from));
    await budget.sync();
    expect(budget.view().device).toBe('0');
    expect(await letters(io, BUDGET)).toEqual(['0', 'A']);
    expect([...io.files].filter(([k]) => k.startsWith(from))).toEqual(oldFolder);
  });

  it('a first sync cut off after registering keeps its letter: the retry is the same device (E5)', async () => {
    const isDiff = (p: string) => p.endsWith('.ydiff');
    // The diff never goes up, three syncs running (no signal at the counter); it went up but the answer was lost;
    // the device file after it was cut.
    const cases = [
      { times: 3, cut: () => isDiff, when: 'before' },
      { times: 1, cut: () => isDiff, when: 'after' },
      {
        times: 1,
        cut: () =>
          (
            (n) => (p: string) =>
              p.includes('/devices/') && ++n === 2
          )(0),
        when: 'before',
      },
    ] as const;
    for (const { times, cut, when } of cases) {
      const io = sampleBudget();
      const flaky = new FlakyIO(io);
      const { budget, origin } = setup(flaky);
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
      origin.online = false;
      budget.open(BUDGET);
      await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
      origin.online = true;
      budget.change({ add: draft() });
      for (let i = 0; i < times; i++) {
        flaky.cutNext(cut(), when);
        await budget.sync();
        expect(budget.view().status.kind).toBe('error');
      }
      await budget.sync();
      expect(budget.view()).toMatchObject({ waiting: 0, device: '0', status: { kind: 'ok' } });
      expect(await letters(io, BUDGET)).toEqual(['0', 'A']);
      expect((await desktopLoads(io)).filter((e) => e.memo === 'milk')).toHaveLength(1);
    }
  });

  it("an upload in doubt is judged by this device's own counter, not by whoever has its letter in a new data folder", async () => {
    const io = loadFixture();
    const flaky = new FlakyIO(io);
    const { budget } = setup(flaky);
    budget.open(BUDGET);
    await budget.sync();
    expect(budget.view().device).toBe('0');
    budget.change({ add: draft({ accountId: '3192A8BB-0172-7830-F16F-9A65B6B6911B', categoryId: null }) });
    flaky.cutNext((p) => p.endsWith('.ydiff'), 'before');
    await budget.sync();
    expect(budget.view().waiting).toBe(1);
    // Desktop compacts into a new data folder (E3), where another phone has since registered as 0 and made 9 changes.
    const meta = JSON.parse(io.files.get(`${BUDGET}/Budget.ymeta`)!);
    const from = `${BUDGET}/${meta.relativeDataFolderName}`;
    const to = `${BUDGET}/data2~22222222`;
    for (const [k, v] of [...io.files])
      if (k.startsWith(`${DESKTOP}/`) || k === `${DATA}/devices/A.ydevice`) io.files.set(k.replace(from, to), v);
    io.files.set(`${BUDGET}/Budget.ymeta`, JSON.stringify({ ...meta, relativeDataFolderName: 'data2~22222222' }));
    io.files.set(
      `${to}/devices/0.ydevice`,
      JSON.stringify({
        formatVersion: '1.2',
        deviceGUID: 'OTHER-PHONE',
        shortDeviceId: '0',
        hasFullKnowledge: false,
        knowledge: '0-9,A-67',
        knowledgeInFullBudgetFile: null,
      }),
    );
    io.files.set(
      `${to}/OTHER-PHONE/0-0,A-67_0-9.ydiff`,
      JSON.stringify({
        shortDeviceId: '0',
        deviceGUID: 'OTHER-PHONE',
        startVersion: '0-0,A-67',
        endVersion: '0-9,A-67',
        items: [
          {
            entityType: 'payee',
            entityId: 'P-OTHER',
            entityVersion: '0-9',
            name: 'Other phone payee',
            isTombstone: false,
          },
        ],
      }),
    );
    await budget.sync();
    expect(budget.view()).toMatchObject({ device: '1', waiting: 0, status: { kind: 'ok' } });
    expect((await desktopLoads(io)).filter((e) => e.memo === 'milk')).toHaveLength(1);
  });

  it('signing out while a sync runs keeps it signed out: the sync writes nothing back on the phone', async () => {
    const { budget, origin } = await opened();
    budget.change({ add: draft() });
    const running = budget.sync();
    budget.forget();
    await running;
    expect([...origin.data.keys()].filter((k) => k.startsWith('dollar-duty.phone'))).toEqual([]);
    expect(origin.data.get('dollar-duty.open')).toBeUndefined();
    expect(budget.view()).toMatchObject({ path: '', waiting: 0 });
  });

  it('signing out drops what waits for every budget but keeps the device of each (E2)', async () => {
    const { budget, io } = setup(two());
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ add: draft({ accountId: '3192A8BB-0172-7830-F16F-9A65B6B6911B', categoryId: null }) });
    budget.forget();
    expect(budget.view()).toMatchObject({ path: '', waiting: 0 });
    budget.open(BUDGET);
    expect(budget.view().waiting).toBe(0);
    await budget.sync();
    expect(budget.view().device).toBe('0');
    expect(await letters(io, BUDGET)).toEqual(['0', 'A']);
  });

  /** The sample budget, and a copy of it under another name. */
  const twoSamples = () => {
    const io = sampleBudget();
    for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
    return io;
  };

  it('says what waits in the budgets not open, which signing out would drop too', async () => {
    const { budget, origin } = setup(twoSamples());
    budget.open(BUDGET);
    await budget.sync();
    expect(budget.view().waitingElsewhere).toEqual([]);
    origin.online = false;
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    budget.change({ note: 'later', month: '2026-10', categoryId: null });
    expect(budget.view().waitingElsewhere).toEqual([]);
    budget.open(OTHER);
    expect(budget.view()).toMatchObject({ waiting: 0, waitingElsewhere: [{ name: 'Test', waiting: 2 }] });
  });

  it('syncs every budget with something waiting, the ones not open too, before signing out', async () => {
    const io = twoSamples();
    const { budget, origin } = setup(io);
    budget.open(BUDGET);
    await budget.sync();
    origin.online = false;
    budget.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    budget.open(OTHER);
    expect(await budget.syncAll()).toEqual({ kind: 'offline' });
    expect(budget.view().waitingElsewhere).toEqual([{ name: 'Test', waiting: 1 }]);
    origin.online = true;
    expect(await budget.syncAll()).toBeNull();
    expect(budget.view().waitingElsewhere).toEqual([]);
    expect((await desktopLoads(io)).find((e) => e.entityId === `MCB/2026-10/${GROCERIES}`)?.budgeted).toBe(80);
  });

  it('says so when syncing first leaves a change that cannot be sent', async () => {
    const { budget, io } = await opened();
    budget.change({ add: draft({ accountId: 'VISA', memo: 'on the card' }) });
    const v = desktopVersion();
    io.files.set(
      `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: `A-${v}`,
        endVersion: `A-${v + 1}`,
        items: [
          {
            entityType: 'account',
            entityId: 'VISA',
            entityVersion: `A-${v + 1}`,
            accountName: 'Visa',
            isTombstone: true,
          },
        ],
      }),
    );
    expect(await budget.syncAll()).toEqual({ kind: 'unsendable' });
    expect(budget.view().waiting).toBe(1);
  });

  it('finds the budgets in Dropbox, or says why it could not', async () => {
    const { budget } = setup(two());
    expect(await budget.find()).toEqual({
      choices: [expect.objectContaining({ name: 'Other' }), expect.objectContaining({ name: 'Test' })],
      problem: null,
    });
    const broken = setup({
      ...new MemoryIO(),
      entries: () => Promise.reject(new Error('Dropbox didn’t respond.')),
      list: () => Promise.resolve([]),
      read: () => Promise.reject(new Error('x')),
      write: async () => {},
      create: async () => {},
    } as never);
    expect(await broken.budget.find('/Elsewhere')).toEqual({
      choices: [],
      problem: { kind: 'failed', reason: 'Dropbox didn’t respond.' },
    });
    broken.origin.online = false;
    expect((await broken.budget.find()).problem).toEqual({ kind: 'offline' });
  });
});

// The waiting changes as one value: whatever is changed, the count is what waits and each thing waits once.
describe('what waits', () => {
  // Many generated runs: about 2 s alone, more on a loaded machine (TLC, the oracle), so it has room of its own.
  it('whatever is changed, in whatever order, each thing waits once and the count says how many', {
    timeout: 60_000,
  }, async () => {
    const { budget } = await opened();
    const ops = fc.array(
      fc.oneof(
        fc.record({ add: fc.integer({ min: 1, max: 9999 }) }),
        fc.record({
          budget: fc.integer({ min: 0, max: 5000 }),
          month: fc.constantFrom('2026-09', '2026-10'),
          categoryId: fc.constantFrom(GROCERIES, DINING),
        }),
        fc.record({ edit: fc.constantFrom('T2', 'T3', 'T5'), memo: fc.constantFrom('a', 'b') }),
        fc.record({ remove: fc.constantFrom('T2', 'T3', 'T5', 'unsent') }),
        fc.record({
          note: fc.constantFrom('', 'x', 'y'),
          month: fc.constantFrom('2026-09', '2026-10'),
          categoryId: fc.constantFrom(null, GROCERIES),
        }),
      ),
      { maxLength: 20 },
    );
    const row = (id: string) =>
      id === 'unsent' ? budget.view().unsent[0] : budget.view().activity.find((t) => t.id === id);
    fc.assert(
      fc.property(ops, (list) => {
        for (const op of list) {
          if ('add' in op) budget.change({ add: draft({ amount: -op.add / 100 }) });
          else if ('budget' in op) budget.change(op);
          else if ('edit' in op) row(op.edit) && budget.change({ edit: row(op.edit)!.id, set: { memo: op.memo } });
          else if ('remove' in op) row(op.remove) && budget.change({ remove: row(op.remove)!.id });
          else budget.change(op);
          const v = budget.view();
          const keys = [
            ...v.unsent.map((t) => t.id),
            ...v.months.flatMap((m) => m.waiting.map((c) => `${m.month}/${c}`)),
          ];
          expect(new Set(keys).size).toBe(keys.length);
          expect(v.waiting).toBeGreaterThanOrEqual(keys.length);
        }
      }),
      { numRuns: runs(50) },
    );
  });

  it('one entry per budgeted category and month, per note, and per changed transaction', async () => {
    const { budget } = await opened();
    budget.change({ budget: 1, month: '2026-10', categoryId: GROCERIES });
    budget.change({ budget: 2, month: '2026-10', categoryId: GROCERIES });
    budget.change({ note: 'a', month: '2026-10', categoryId: GROCERIES });
    budget.change({ note: 'b', month: '2026-10', categoryId: GROCERIES });
    budget.change({ edit: 'T2', set: { memo: 'x' } });
    budget.change({ edit: 'T2', set: { memo: 'y' } });
    budget.change({ add: draft() });
    expect(budget.view().waiting).toBe(4);
  });
});

// The hourly backup, with full files off: with them on, the first sync backs up before the first full file
// (full-file-switch.test.ts), and a budget whose desktop file is broken loads from this phone's own.
describe('backups and Load Another Version (F6)', () => {
  /** The backups listed once the one after the last sync has landed: it takes its own turn with the sync lock. */
  const settled = async (budget: Budget) => {
    await vi.waitFor(async () => expect((await budget.opened().backups()).length).toBeGreaterThan(0));
    return budget.opened().backups();
  };

  it('backs up after a sync that sent something, and not again within the hour', async () => {
    const { budget, io } = await opened(undefined, false);
    expect(await budget.opened().backups()).toEqual([]);
    budget.change({ add: draft() });
    await budget.sync();
    const [first] = await settled(budget);
    expect(first).toMatchObject({ letter: '0' });
    budget.change({ add: draft({ memo: 'bread' }) });
    await budget.sync();
    await budget.sync();
    expect([...io.files.keys()].filter((k) => k.endsWith('.y4backup'))).toHaveLength(1);
  });

  it('refuses while changes wait, then restores into a new data folder that desktop loads, and syncs on there', async () => {
    const { budget, io, origin } = await opened(undefined, false);
    budget.change({ add: draft() });
    await budget.sync();
    const [backup] = await settled(budget);
    origin.online = false;
    budget.change({ add: draft({ memo: 'not in the backup' }) });
    await expect(budget.opened().restore(backup)).rejects.toThrow(/have not reached Dropbox/);
    origin.online = true;
    await budget.sync();
    await budget.opened().restore(backup);
    expect(budget.view()).toMatchObject({ device: 'A', waiting: 0, status: { kind: 'ok' } });
    const meta = JSON.parse(io.files.get(`${BUDGET}/Budget.ymeta`) ?? '{}');
    expect(meta.relativeDataFolderName).toMatch(/^data\d+-[0-9A-F]{8}$/);
    const memos = async () => (await desktopLoads(io)).filter((e) => e.entityType === 'transaction').map((e) => e.memo);
    expect(await memos()).toContain('milk');
    expect(await memos()).not.toContain('not in the backup');
    budget.change({ add: draft({ memo: 'after' }) });
    await budget.sync();
    expect(await memos()).toContain('after');
  });

  it('restores the newest backup that can be read when the budget itself cannot be loaded (F7)', async () => {
    const { budget, io } = await opened(undefined, false);
    budget.change({ add: draft() });
    await budget.sync();
    const [good] = await settled(budget);
    // A newer backup that is not a zip, and desktop's full file broken: a new phone can't load the budget.
    const damaged = good.file.replace(/_\d{2}-\d{2}-\d{2}_/, '_23-59-59_').replace(/^Backup_\d{4}/, 'Backup_2099');
    io.files.set(`${BUDGET}/${damaged}`, 'not a zip');
    const full = [...io.files.keys()].find((k) => k.startsWith(DESKTOP) && k.endsWith('Budget.yfull')) ?? '';
    io.files.set(full, '{ broken');
    const later = createBudget(new Origin(io).tab());
    await later.open(BUDGET);
    expect(later.view()).toMatchObject({ loaded: false, status: { kind: 'error', problem: { kind: 'unreadable' } } });
    expect((await later.opened().backups())[0].file).toBe(damaged);
    expect(await later.opened().restoreLatest()).toMatchObject({ file: good.file });
    expect(later.view()).toMatchObject({ loaded: true, device: 'A', status: { kind: 'ok' } });
    expect((await desktopLoads(io)).map((e) => e.memo)).toContain('milk');
  });
});
