// Two tabs of Dollar Duty open at once (two Safari tabs, or two windows on a Mac). They share one
// localStorage, so one deviceGUID and one outbox, but each has its own copy of src/engine/sync and so
// its own "one run at a time" guard. Without a lock shared between tabs, both sync as device B
// together (docs/sync/05-single-writer.md).
//
// This file drives the app's real sync (src/engine/budget/session/session.ts) twice, as two tabs sharing one
// origin's storage and Web Locks, against one in-memory Dropbox, and checks what desktop would load
// afterwards.
//
// It does not try to close the record-write window: `change()` / `undoOrRedo()` read the record and
// `save()` it back in one synchronous block, and localStorage has no atomic compare-and-set, so two
// processes could still pre-empt each other between the `getItem` and the `setItem` and lose a write.
// That window is accepted (a documented won't-fix): on an iPhone only one page runs in the foreground,
// so it needs a desktop browser with two tabs saving and syncing in the same microsecond.
import { afterEach, expect, it, vi } from 'vitest';
import { createBudget } from '../support/one-budget';
import { type BrowseIO, type Entity, type MemoryIO, openFolder } from '../../src/engine/sync';
import { openDevice } from '../../src/engine/sync/device';
import { ACCOUNT, BUDGET, DATA, DESKTOP, loadFixture } from '../support/fixture';
import { Origin } from '../support/origin';

const DINING = 'A19';

/** A tab of the origin, reaching the folder through `folder`, once it has the budget loaded. */
async function openTab(origin: Origin, folder: BrowseIO = origin.folder) {
  const env = origin.tab(folder);
  const budget = createBudget(env);
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  return { budget, close: () => env.close() };
}

/** Holds the first diff upload until released, so a test can run another tab in between. */
class GatedIO implements BrowseIO {
  private open!: () => void;
  private readonly opened = new Promise<void>((r) => (this.open = r));
  private arrived!: () => void;
  /** Resolves once the tab has loaded the folder, applied its changes and is about to upload its diff. */
  readonly waiting = new Promise<void>((r) => (this.arrived = r));
  private held = false;
  private frozen = false;
  /** `freezeAfterUpload`: the tab is suspended (iOS backgrounds it) or closed right after its diff is uploaded. */
  constructor(
    private readonly inner: BrowseIO,
    private readonly opts: { freezeAfterUpload?: boolean } = {},
  ) {}
  release() {
    this.open();
  }
  private live<T>(op: () => Promise<T>): Promise<T> {
    return this.frozen ? new Promise<T>(() => {}) : op();
  }
  list = (p: string) => this.live(() => this.inner.list(p));
  entries = (p: string) => this.live(() => this.inner.entries(p));
  read = (p: string) => this.live(() => this.inner.read(p));
  write = (p: string, c: string) => this.live(() => this.inner.write(p, c));
  readBytes = (p: string) => this.live(() => this.inner.readBytes(p));
  createBytes = (p: string, c: Uint8Array) => this.live(() => this.inner.createBytes(p, c));
  remove = (p: string) => this.live(() => this.inner.remove(p));
  moveFolder = (f: string, t: string) => this.live(() => this.inner.moveFolder(f, t));
  removeFolder = (p: string) => this.live(() => this.inner.removeFolder(p));
  create = (p: string, c: string) =>
    this.live(async () => {
      if (this.held || !p.endsWith('.ydiff')) return this.inner.create(p, c);
      this.held = true;
      this.arrived();
      await this.opened;
      await this.inner.create(p, c);
      if (this.opts.freezeAfterUpload) this.frozen = true;
    });
}

const coffee = (memo: string) => ({
  add: {
    accountId: ACCOUNT,
    transferAccountId: null,
    date: '2026-10-15',
    amount: -50,
    payee: { id: null, name: 'Corner Cafe' },
    categoryId: DINING,
    memo,
    cleared: false,
    flag: null,
  },
});

type Item = {
  entityId: string;
  entityType: string;
  entityVersion: string;
  name?: string;
  memo?: string;
  isTombstone?: boolean;
  payeeId?: string;
};

/** Every item of every diff this phone (device B) published, with the file it came from. */
function phoneItems(io: MemoryIO, guid: string): (Item & { file: string })[] {
  return [...io.files]
    .filter(([k]) => k.startsWith(`${DATA}/${guid}/`) && k.endsWith('.ydiff'))
    .flatMap(([k, c]) => (JSON.parse(c).items as Item[]).map((i) => ({ ...i, file: k.split('/').pop()! })));
}

afterEach(() => {
  vi.useRealTimers();
});

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Device B's version stamps that name more than one entity state (C7). */
function reusedStamps(io: MemoryIO, guid: string): string[] {
  const byStamp = new Map<string, Set<string>>();
  for (const { file: _f, ...state } of phoneItems(io, guid))
    byStamp.set(state.entityVersion, (byStamp.get(state.entityVersion) ?? new Set()).add(JSON.stringify(state)));
  return [...byStamp].filter(([, states]) => states.size > 1).map(([stamp]) => stamp);
}

/** Device B's diffs as counter ranges; one writer gives ranges that follow on without overlap. */
function overlappingDiffs(io: MemoryIO, guid: string): string[] {
  const ranges = [...io.files.keys()]
    .filter((k) => k.startsWith(`${DATA}/${guid}/`) && k.endsWith('.ydiff'))
    .map((k) => {
      const d = JSON.parse(io.files.get(k)!);
      const b = (vv: string) => Number(/B-(\d+)/.exec(vv)?.[1] ?? 0);
      return { file: k.split('/').pop()!, from: b(d.startVersion), to: b(d.endVersion) };
    })
    .sort((x, y) => x.from - y.from);
  return ranges.filter((r, i) => i > 0 && r.from < ranges[i - 1].to).map((r) => r.file);
}

const COFFEE_SHOP = {
  shortDeviceId: 'A',
  startVersion: 'A-67',
  endVersion: 'A-68',
  items: [
    {
      entityType: 'payee',
      entityId: 'P-DESKTOP',
      entityVersion: 'A-68',
      name: 'Corner Cafe',
      enabled: true,
      autoFillCategoryId: null,
      isTombstone: false,
    },
  ],
};

/** Desktop left open: it takes in whatever diffs its knowledge does not already cover. The files it skipped as known. */
async function desktopSyncsAgain(io: MemoryIO, desktop: ReturnType<typeof openDevice>) {
  const files = [...io.files]
    .filter(([k]) => k.startsWith(`${DATA}/`) && k.endsWith('.ydiff'))
    .map(([k, content]) => ({ name: k.split('/').pop()!, content, path: k }));
  const { alreadyKnown } = await desktop.receive(files);
  return files.filter((f) => alreadyKnown.includes(f.name)).map((f) => f.path);
}

/** Desktop as it opens the folder now, and stays open. */
const desktopOpens = async (io: MemoryIO) => openDevice('A', await openFolder(io, BUDGET, { as: 'desktop' }));

const memosIn = (r: { entities: ReadonlyMap<string, Entity> }) =>
  ([...r.entities.values()] as Item[])
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone && (e.memo === 'coffee' || e.memo === 'tea'))
    .map((e) => e.memo)
    .sort();

/** This browser's device GUID in the budget, as the tabs keep it. */
const deviceOf = (origin: Origin) => JSON.parse(origin.data.get('dollar-duty.devices')!)[BUDGET].deviceGUID as string;

it('two tabs syncing at once publish one consistent history that desktop loads in full', async () => {
  const io = loadFixture();
  const origin = new Origin(io);
  origin.data.set('dollar-duty.open', BUDGET);

  // Tab 1 opens the budget and registers this browser as device B.
  const gate = new GatedIO(io);
  const tab1 = await openTab(origin, gate);
  expect(tab1.budget.view().device).toBe('0');
  const guid = deviceOf(origin);

  // A second tab of the same origin: same storage, so same device.
  const tab2 = await openTab(origin);
  expect(tab2.budget.view().device).toBe('0');

  // Coffee is entered. Tab 1 starts syncing it and gets as far as uploading its diff.
  tab1.budget.change(coffee('coffee'));
  const first = tab1.budget.sync();
  await gate.waiting;

  // Meanwhile desktop syncs: it has a "Corner Cafe" payee of its own.
  io.files.set(`${DESKTOP}/A-67_A-68.ydiff`, JSON.stringify(COFFEE_SHOP));

  // Tea is entered in the other tab, which comes to the front and syncs. It has to wait for tab 1.
  tab2.budget.change(coffee('tea'));
  const second = tab2.budget.sync();
  await tick();
  expect(phoneItems(io, guid), 'tab 2 published while tab 1 was syncing').toEqual([]);

  gate.release();
  await Promise.all([first, second]);

  expect(tab1.budget.view().waiting).toBe(0);
  expect(overlappingDiffs(io, guid), 'device B published overlapping diffs').toEqual([]);
  expect(reusedStamps(io, guid), 'device B version stamps reused for different entity states').toEqual([]);
  expect(memosIn(await openFolder(io, BUDGET, { as: 'desktop' })), 'desktop has coffee and tea, once each').toEqual([
    'coffee',
    'tea',
  ]);
});

it('a diff from the second tab is not skipped by desktop as already known', async () => {
  const io = loadFixture();
  const origin = new Origin(io);
  origin.data.set('dollar-duty.open', BUDGET);
  const gate1 = new GatedIO(io, { freezeAfterUpload: true });
  const tab1 = await openTab(origin, gate1);
  const guid = deviceOf(origin);
  const tab2 = await openTab(origin);

  // Coffee is entered; tab 1 loads the folder and is about to upload. Right after the upload it goes
  // to the background, still holding the lock, so it never runs a second round or clears the outbox.
  tab1.budget.change(coffee('coffee'));
  void tab1.budget.sync();
  await gate1.waiting;

  // Desktop publishes its own "Corner Cafe" payee.
  io.files.set(`${DESKTOP}/A-67_A-68.ydiff`, JSON.stringify(COFFEE_SHOP));

  // Tea is entered in tab 2, which tries to sync.
  tab2.budget.change(coffee('tea'));
  const second = tab2.budget.sync();

  // Tab 1's upload lands, and desktop syncs: it now knows 0 up to 0-2.
  gate1.release();
  await tick();
  const desktop = await desktopOpens(io);
  expect(memosIn(desktop)).toEqual(['coffee']);
  const importedBefore = new Set(phoneItems(io, guid).map((i) => i.file));

  // However long tab 1 stays frozen, tab 2 publishes nothing.
  for (let i = 0; i < 5; i++) await tick();
  expect(new Set(phoneItems(io, guid).map((i) => i.file))).toEqual(importedBefore);

  // Tab 1 is closed: its lock goes, and tab 2 syncs from the folder as it is now.
  tab1.close();
  await second;
  const skipped = await desktopSyncsAgain(io, desktop);

  expect(tab2.budget.view().waiting).toBe(0);
  const phone = await openFolder(io, BUDGET, { as: 'phone' });
  expect(
    skipped
      .filter((p) => p.includes(`/${guid}/`))
      .map((p) => p.split('/').pop()!)
      .filter((f) => !importedBefore.has(f)),
    'desktop skipped a phone diff as already known',
  ).toEqual([]);
  expect(reusedStamps(io, guid)).toEqual([]);
  expect(memosIn(desktop), 'desktop has tea').toEqual(['coffee', 'tea']);
  expect(memosIn(phone), 'Dollar Duty shows what desktop has').toEqual(memosIn(desktop));
});
