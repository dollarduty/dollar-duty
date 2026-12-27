// The demo budget ("?demo"): the app on an in-memory sample budget. Its stand-ins implement the same interfaces as the
// browser's (storage, cache, folder, locks, account), so the budget and the screens cannot tell them apart. Nothing the
// demo holds outlives the page but the device's own choices (its view and its look): a reload starts again from the sample.
import { addMonths, dayAt, IMMEDIATE_INCOME } from '../../engine/budget/model';
import type { Env, Journal } from '../../engine/budget/session';
import { APPEARANCE_KEY, createSettings } from '../../engine/prefs';
import type { Device } from '../../engine/prefs/device';
import { browserScreen, deviceView } from '../../engine/prefs/view';
import { type KeyValue, memoryKeyValue, scopedKeyValue } from '../../engine/kv';
import type { Phone } from './phone';
import { type BrowseIO, type Entity, grantingLocks, MemoryIO, withSyncLock, writeEntries } from '../../engine/sync';
import { browserBank } from './bank';
import {
  builtInAppKey,
  DEMO_CONNECT,
  DEMO_LOCAL,
  DEMO_NYNAB,
  DEMO_ROWS,
  DEMO_SHOWCASE,
  SITE,
  STORAGE_PREFIX,
} from './config';
import { createConnectEnv } from './demo-connect';
import { demoHistory } from './demo-history';

/** This origin's localStorage; deviceView catches what a browser without one throws. */
const browserStorage: KeyValue = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
};

export const DEMO_BUDGET = '/YNAB/Demo Budget~D293CE43.ynab4';
/** Where "?demo=local" puts the real budget's copy; its name says it is one. */
export const LOCAL_BUDGET = '/YNAB/Local Copy.ynab4';

/** Where "?demo&budget=showcase" puts the showcase budget (demo-showcase.ts). */
export const SHOWCASE_BUDGET = '/YNAB/Home Budget~5A0CA5E1.ynab4';

/** The demo's environment: every part in memory, with the sample budget as its folder. "?demo=connect" is the separate new-user connect demo (demo-connect.ts). */
export function createDemoEnv(): Phone {
  if (DEMO_CONNECT) return createConnectEnv({ existingFolder: () => load(DEMO_ROWS) });
  // The sample budget is the one open from the start, as it was before the demo had its own storage.
  const memory = memoryKeyValue({
    [`${STORAGE_PREFIX}open`]: DEMO_LOCAL ? LOCAL_BUDGET : DEMO_SHOWCASE ? SHOWCASE_BUDGET : DEMO_BUDGET,
  });
  // The look is the device's, like its view (below): kept in the browser, where index.html's first paint reads it, so a
  // reload keeps light or dark. Everything else stays in memory.
  const deviceKey = (k: string) => (k === APPEARANCE_KEY ? browserStorage : memory);
  const storage: KeyValue = {
    getItem: (k) => deviceKey(k).getItem(k),
    setItem: (k, v) => deviceKey(k).setItem(k, v),
    removeItem: (k) => deviceKey(k).removeItem(k),
  };
  const cached = new Map<string, Entity[]>();
  const settings = createSettings(storage, { prefix: STORAGE_PREFIX, defaultAppKey: '' });
  // Signed in from the start; sign-in and sign-out only change this flag, and no page is left.
  let signedIn = true;
  const scoped = scopedKeyValue(storage, STORAGE_PREFIX);
  const locks = grantingLocks();
  const journal: Journal = { ...scoped, onOtherTab: () => undefined };
  const env: Env = {
    journal,
    snapshot: {
      load: async (path) => cached.get(path) ?? null,
      save: async (path, entities) => void cached.set(path, entities),
    },
    folder: DEMO_LOCAL ? lazyIO(loadLocal) : DEMO_SHOWCASE ? lazyIO(loadShowcase) : demoIO(DEMO_ROWS),
    exclusive: (fn, onWaiting) => withSyncLock('dollar-duty-sync-demo', fn, { locks, onWaiting }),
    clock: Date.now,
    newId: () => crypto.randomUUID().toUpperCase(),
    durable: () => undefined,
    network: { online: () => globalThis.navigator?.onLine ?? false, onWake: () => undefined },
  };
  const account: Device['account'] = {
    signedIn: () => signedIn,
    accessEnded: () => false,
    signIn: async (appKey) => {
      settings.prefs.set({ appKey });
      signedIn = true;
    },
    finishSignIn: async () => false,
    email: async () => 'Demo',
    signOut: () => {
      signedIn = false;
    },
    // The demo's budget is in memory, and its sign-in never touched the real one: there is nothing of the browser's to forget.
    forgetBrowser: async () => undefined,
  };
  // Which view this device gets is the device's, not the sample budget's: kept in the browser like the real app's, so
  // the demo's "Phone view" link, which leaves the demo for the main page, isn't sent straight back to the desktop.
  const view = deviceView(browserStorage, browserScreen);
  return {
    env,
    device: { settings, builtInAppKey, storageKept: () => null, account, bank: browserBank(), view, site: SITE },
    storageBlocked: false,
  };
}

/** The demo budget's folder, with `rows` transactions of made-up history. Its files load the first time it is read, so only the demo downloads them. */
export function demoIO(rows = 0): BrowseIO {
  return lazyIO(() => load(rows));
}

/** A folder in memory that `fill` makes the first time it is read. A fill that fails (no signal) is tried again on the next read. */
export function lazyIO(fill: () => Promise<MemoryIO>): BrowseIO {
  let loaded: Promise<MemoryIO> | null = null;
  const io = () =>
    (loaded ??= fill().catch((e: unknown) => {
      loaded = null;
      throw e;
    }));
  return {
    list: (p) => io().then((m) => m.list(p)),
    entries: (p) => io().then((m) => m.entries(p)),
    read: (p) => io().then((m) => m.read(p)),
    write: (p, c) => io().then((m) => m.write(p, c)),
    create: (p, c) => io().then((m) => m.create(p, c)),
    readBytes: (p) => io().then((m) => m.readBytes(p)),
    createBytes: (p, c) => io().then((m) => m.createBytes(p, c)),
    remove: (p) => io().then((m) => m.remove(p)),
    moveFolder: (f, t) => io().then((m) => m.moveFolder(f, t)),
    removeFolder: (p) => io().then((m) => m.removeFolder(p)),
  };
}

/** The copy of a real budget the dev server hands over, in memory, so nothing reaches the copy. */
async function loadLocal(): Promise<MemoryIO> {
  const response = await fetch('/__local-budget.json', { cache: 'no-store' });
  const body = (await response.json().catch(() => ({
    error: `The dev server answered ${response.status}; ?demo=local needs a server that gives it a budget at /__local-budget.json.`,
  }))) as { name: string; files: Record<string, string> } | { error: string };
  if ('error' in body) throw new Error(body.error);
  const io = new MemoryIO();
  for (const [path, content] of Object.entries(body.files)) io.files.set(LOCAL_BUDGET + path, content);
  return io;
}

/** The sample budget's files, as text by path. */
const sampleFiles = () =>
  import.meta.glob<string>('./demo-budget/**/*.{ymeta,ydevice,yfull,ydiff}', { query: '?raw', import: 'default' });
const DATA = 'data1~D830554C/ACD9E8B4-8F14-601D-3F15-9A4E22298986';
const DEVICE = 'ACD9E8B4-8F14-601D-3F15-9A4E22298986';

/** The showcase budget: the sample's files with its categories and everything in them changed for the showcase's. */
export async function loadShowcase(): Promise<MemoryIO> {
  const { showcaseGroups, showcaseItems, showcaseTargets } = await import('./demo-showcase');
  const io = new MemoryIO();
  for (const [path, content] of Object.entries(sampleFiles())) {
    if (path.endsWith('.ydiff')) continue; // the full file already holds it
    const text = await content();
    io.files.set(
      SHOWCASE_BUDGET + path.slice('./demo-budget'.length),
      path.endsWith('.yfull') ? withGroups(text, showcaseGroups()) : text,
    );
  }
  const today = dayAt(Date.now());
  addItems(io, `${SHOWCASE_BUDGET}/${DATA}`, showcaseItems(today));
  await writeEntries(
    io,
    SHOWCASE_BUDGET,
    'targets',
    DEVICE,
    showcaseTargets(today),
    new Date(Date.now()).toISOString(),
  );
  return io;
}

/** A full file with `groups` for its categories, and no accounts, payees, transactions or months of its own. */
function withGroups(yfull: string, groups: Record<string, unknown>[]): string {
  const full = JSON.parse(yfull);
  const hidden = full.masterCategories.filter((g: { entityId: string }) => g.entityId.startsWith('MasterCategory/'));
  const stamped = groups.map((g) => ({
    ...g,
    entityVersion: 'A-5',
    subCategories: (g.subCategories as object[]).map((c) => ({ ...c, entityVersion: 'A-6' })),
  }));
  return JSON.stringify({
    ...full,
    masterCategories: [...hidden, ...stamped],
    accounts: [],
    payees: [],
    transactions: [],
    scheduledTransactions: [],
    accountMappings: [],
    monthlyBudgets: [],
  });
}

/** Writes `items` as the change after the sample's last, each with its own version, A-68 onwards, as desktop would have stamped them. */
function addItems(io: MemoryIO, data: string, unstamped: object[]): void {
  const items = unstamped.map((item, i) => ({ ...item, entityVersion: `A-${68 + i}`, isTombstone: false }));
  const end = 67 + items.length;
  io.files.set(
    `${data}/A-67_A-${end}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', dataVersion: '4.2', startVersion: 'A-67', endVersion: `A-${end}`, items }),
  );
}

async function load(rows: number): Promise<MemoryIO> {
  // A copy of the small budget desktop wrote for the tests (test/fixtures/Test~D293CE43.ynab4), kept with the demo so
  // the build reaches nothing in test/.
  const io = new MemoryIO();
  for (const [path, content] of Object.entries(sampleFiles())) {
    io.files.set(DEMO_BUDGET + path.slice('./demo-budget'.length), await content());
  }
  if (DEMO_NYNAB) io.files.set(`${DEMO_BUDGET}/dollar-duty.json`, JSON.stringify({ rules: 'nynab' }));
  // A few more accounts and payees than the bare sample has, as if made on the desktop.
  const payees = ['Trader Joe’s', 'Shell', 'Blue Bottle Coffee', 'Comcast', 'Landlord', 'Employer'].map((name, i) => ({
    entityType: 'payee',
    entityId: `DEMO-P${i}`,
    name,
    enabled: true,
    autoFillCategoryId: ['A16', 'A17', 'A19', 'A9', 'A8', 'Category/__ImmediateIncome__'][i],
  }));
  addItems(io, `${DEMO_BUDGET}/${DATA}`, [
    {
      entityType: 'account',
      entityId: 'DEMO-A1',
      accountName: 'Checking',
      accountType: 'Checking',
      onBudget: true,
      sortableIndex: -1,
    },
    {
      entityType: 'account',
      entityId: 'DEMO-A2',
      accountName: 'Visa',
      accountType: 'CreditCard',
      onBudget: true,
      sortableIndex: 1,
    },
    ...payees,
    ...demoMonths(),
    ...(rows ? demoHistory(rows, dayAt(Date.now()), SPENDING, IMMEDIATE_INCOME) : []),
  ]);
  return io;
}

/** The sample budget's spending categories, the ones made-up history spends in. */
const SPENDING = ['A8', 'A9', 'A12', 'A16', 'A17', 'A18', 'A19', 'A20', 'A24', 'A34', 'A39'];

// Two months of budgeting and spending, ending this month.
function demoMonths() {
  const thisMonth = dayAt(Date.now()).slice(0, 7);
  const month = (offset: number) => addMonths(thisMonth, offset);
  const items: object[] = [];
  let n = 0;
  for (const [offset, plan] of [
    [-1, { A8: 1200, A9: 60, A16: 400, A17: 120, A19: 80 }],
    [0, { A8: 1200, A9: 60, A16: 350, A17: 120, A19: 50 }],
  ] as const) {
    const m = month(offset);
    items.push({ entityType: 'monthlyBudget', entityId: `MB/${m}`, month: `${m}-01` });
    for (const [categoryId, budgeted] of Object.entries(plan)) {
      items.push({
        entityType: 'monthlyCategoryBudget',
        entityId: `MCB/${m}/${categoryId}`,
        parentMonthlyBudgetId: `MB/${m}`,
        categoryId,
        budgeted,
        overspendingHandling: null,
      });
    }
    const spend: [string, string, number, string][] = [
      ['DEMO-A1', 'Category/__ImmediateIncome__', 2400, 'DEMO-P5'],
      ['DEMO-A1', 'A8', -1200, 'DEMO-P4'],
      ['DEMO-A1', 'A9', -59.99, 'DEMO-P3'],
      ['DEMO-A2', 'A16', offset ? -362.4 : -148.25, 'DEMO-P0'],
      ['DEMO-A2', 'A17', offset ? -96 : -41.5, 'DEMO-P1'],
      ['DEMO-A1', 'A19', offset ? -88.6 : -23.75, 'DEMO-P2'],
    ];
    for (const [accountId, categoryId, amount, payeeId] of spend) {
      items.push({
        entityType: 'transaction',
        entityId: `DEMO-T${n++}`,
        accountId,
        categoryId,
        amount,
        payeeId,
        date: `${m}-0${1 + (n % 9)}`,
        cleared: 'Cleared',
        accepted: true,
      });
    }
  }
  return items;
}
