// The budget as the screens use it, one per tab. This is where the phone's parts meet: what they share (desk.ts), the syncs
// that send the log's waiting steps up, the person's edits, what is done to a budget's folder, and which budget is open.
// Everything outside the tab comes in through one Env, so tests can run several tabs of one origin.
import { dayAt, type Rules } from '../../core/math';
import { findBudgets, readRules } from '../../sync';
import { createDesk } from './desk';
import { createEarlier } from './earlier';
import { createEdits } from './edits';
import { createFolders } from './folders';
import { budgetKeys } from './journal';
import { createMaking } from './making';
import { openBudget, type Parts } from './open-budget';
import { problemOf } from './problem';
import { wakeSyncs } from './pull';
import { createReadProgress } from './read-progress';
import { liveReminders } from '../view';
import type { SendPorts } from './send';
import { createSideFiles } from './side-files';
import { createSyncTimer } from './sync-timer';
import type { Budgets, Choice, Env, FirstBudget, Found, OpenBudget, Problem, Unsynced } from './types';
import { upload } from './upload';

export { budgetKeys };

/** How long after a change the sync starts, so changes made together go up together. */
const SYNC_DELAY = 1000;

/** Whether `key` is one the budget keeps in its journal: a change to it in another tab changes what this tab shows. */
function isBudgetKey(key: string | null): boolean {
  const k = budgetKeys();
  return (
    key === k.open ||
    key === k.devices ||
    key === k.phones ||
    key === k.choices ||
    (!!key && key.startsWith(k.phone('')))
  );
}

export function createBudgets(host: Env): Budgets {
  const desk = createDesk(host);
  const { env, storage, statuses, synced, emit, read, generation } = desk;
  const sideFiles = createSideFiles(desk);
  const sendPorts: SendPorts = {
    folder: env.folder,
    read,
    write: desk.write,
    devices: storage.devices,
    snapshot: (at, entities) => env.snapshot.save(at, entities),
    clock: env.clock,
    deviceName: () => storage.choices.get().deviceName,
    keepIfWork: storage.keepIfWork,
    keep: synced.keep,
    fullFiles: () => env.fullFiles?.() ?? true,
    digitIds: () => env.digitIds?.() ?? true,
    cleanUpDiffs: () => env.cleanUpDiffs?.() ?? false,
    progress: createReadProgress(desk),
  };
  /** When each budget's last sync began, failed or not: a wake waits from it (pull.ts), so a failing sync is not run every minute. */
  const lastTried = new Map<string, number>();
  /**
   * When each budget's sync runs: after a change, or now; one per budget. Once a sync has taken in what the other devices
   * did, the phone enters the scheduled transactions due by today, as desktop does when it opens a budget; they go up
   * with the next sync.
   */
  const syncTimer = createSyncTimer({
    delay: SYNC_DELAY,
    run: async (at) => {
      // No wait at all when no draft is open: the sync begins at once, so a sign-out right after it finds it running.
      const g = generation();
      while (edits.drafting()) await edits.drafting();
      if (g !== generation()) return;
      lastTried.set(at, env.clock());
      await upload(at, { env, key: storage.key, statuses, generation, emit, sendPorts });
      const schedules = await sideFiles.refreshAll(at);
      // Not known which schedules only remind: none is entered until it is, as one entered wrongly changes a balance.
      if (!schedules) return;
      // New YNAB clears what goes into a cash account as it is entered; YNAB 4 desktop leaves it uncleared.
      edits.change(at, {
        enterDue: dayAt(env.clock()),
        reminders: liveReminders(schedules).ids,
        ...(read(at).rules === 'nynab' && { clearCash: true }),
      });
    },
  });
  const edits = createEdits(desk, syncTimer);
  const folders = createFolders(desk, syncTimer);
  const making = createMaking(desk, sideFiles);
  // What an earlier version left: removed without a word when nothing in it was unsent; otherwise kept, and the shell asks
  // the person to discard it (discardEarlier).
  const earlier = createEarlier(env.journal, () => emit(null));
  const parts: Parts = { desk, sideFiles, edits, folders, syncTimer, earlierChanges: earlier.count };

  let path = storage.openPath();
  let current: OpenBudget = openBudget(path, parts);

  async function open(next: string): Promise<OpenBudget> {
    path = next;
    const opened = openBudget(next, parts);
    current = opened;
    storage.setOpenPath(next);
    storage.keepIfWork();
    if (!syncTimer.isRunning(next)) statuses.delete(next);
    synced.load(next);
    emit(next);
    await syncTimer.now(next);
    return opened;
  }

  async function newBudgetRules(at = path): Promise<Rules> {
    if (!at) return 'nynab';
    const found = await readRules(env.folder, at);
    if ('unknown' in found)
      throw new Error('The open budget was made by a later version of Dollar Duty. Reload the app to update it.');
    return found.rules;
  }

  /** The one start of this page (`start`): asked again while it runs, or after it opened a budget, it is the same. */
  let starting: Promise<Problem | null> | null = null;
  function start(first?: FirstBudget): Promise<Problem | null> {
    if (path) return Promise.resolve(null);
    starting ??= startOnce(first).then((problem) => {
      // A start that failed can be tried again (Try again, or back online).
      if (problem) starting = null;
      return problem;
    });
    return starting;
  }

  async function startOnce(first?: FirstBudget): Promise<Problem | null> {
    const latest = (choices: Choice[]) =>
      choices.filter((c) => c.kind === 'budget').sort((a, b) => (b.edited ?? '').localeCompare(a.edited ?? ''))[0]
        ?.path ?? null;
    const found = await find();
    if (found.problem) return found.problem;
    let at = latest(found.choices);
    if (!at) {
      if (!env.network.online()) return { kind: 'offline' };
      // Not asked for: nothing is written, and the person chooses to import, create, open another folder or try the demo.
      if (!first) return { kind: 'no-budget' };
      try {
        // Only if the folder is still empty: another tab, or a second sign-in, may have just made one.
        const got = await making.make(first.budget, async () => latest(await findBudgets(env.folder)));
        if (got.made) first.made(got.path);
        at = got.path;
      } catch (e) {
        return problemOf(e, env.network.online());
      }
    }
    // Another budget opened meanwhile (another tab chose one): that one stays.
    if (!path) await open(at);
    return null;
  }

  /** None is open: the screens start again (`start`). */
  function closeBudget() {
    path = '';
    current = openBudget('', parts);
    starting = null;
  }

  async function rename(at: string, name: string): Promise<string> {
    const to = await folders.rename(at, name);
    if (to === at) return at;
    if (path === at) await open(to);
    else emit(null);
    return to;
  }

  /** With the open budget gone, `start` opens another. */
  async function remove(at: string): Promise<void> {
    await folders.remove(at);
    if (path === at) closeBudget();
    emit(null);
  }

  async function syncAll(): Promise<Unsynced | null> {
    await Promise.all(storage.waitingAt().map(syncTimer.now));
    const left = storage.waitingAt();
    if (!left.length) return null;
    if (!env.network.online()) return { kind: 'offline' };
    const failed = left.map((p) => statuses.get(p)).find((s) => s?.kind === 'error');
    // Otherwise what is left was set aside: desktop made it impossible (the sync told why).
    return failed?.problem ? { kind: 'failed', problem: failed.problem } : { kind: 'unsendable' };
  }

  async function find(at?: string): Promise<Found> {
    try {
      return { choices: await findBudgets(env.folder, at), problem: null };
    } catch (e) {
      return { choices: [], problem: problemOf(e, env.network.online()) };
    }
  }

  function forget() {
    // Ends every sync's right to write back, drops what the syncs left, and cancels the scheduled ones: a scheduled sync
    // of a budget just forgotten must not run, since it would find no record to send.
    desk.countForget();
    synced.clear();
    statuses.clear();
    syncTimer.cancelAll();
    storage.forgetRecords();
    closeBudget();
    emit(null);
  }

  // Another tab changed what waits, or synced: show it, with the budget it synced.
  env.journal.onOtherTab((k) => {
    if (!isBudgetKey(k)) return;
    // Another tab renamed or deleted the budget open here: follow it to its new path, or open none.
    if (path && env.journal.getItem(storage.key.phone(path)) === null && storage.openPath() !== path) {
      const moved = storage.openPath();
      if (moved) void open(moved);
      else closeBudget();
    }
    if (path) synced.load(path);
    emit(null);
  });
  // The network came back, the window came to the front, or a minute passed with it in sight: send what waits, and take
  // in what the other devices did meanwhile (pull.ts says when).
  env.network.onWake((reason) => {
    if (!path) return;
    const at = path;
    if (
      wakeSyncs({
        reason,
        online: env.network.online(),
        waiting: current.view().waiting,
        lastTried: lastTried.get(at) ?? null,
        now: env.clock(),
      })
    )
      void syncTimer.now(at);
  });
  if (path) {
    synced.load(path);
    void syncTimer.now(path);
  }

  return {
    opened: () => current,
    open,
    find,
    create: async (budget) => (await making.make(budget)).path,
    importBudget: making.importBudget,
    newBudgetRules,
    start,
    rename,
    remove,
    syncAll,
    discardEarlier: earlier.discard,
    forget,
    deviceName: () => storage.choices.get().deviceName,
    setDeviceName(name) {
      storage.choices.set({ deviceName: name });
      emit(null);
    },
    watch: desk.watch,
  };
}
