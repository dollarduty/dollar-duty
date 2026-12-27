// The budgets the stories draw: the demo budget the app opens with "?demo", made the way main.tsx makes the real one, so a
// story runs the real engine on the sample budget with nothing of the phone's (no Dropbox, no IndexedDB). Each call is a new
// budget, so no story sees what another one changed. Only stories import this (test/architecture.test.ts).
import { createDemoEnv } from '../../adapters/browser/demo';
import { type Budgets, createBudgets, type Status, viewOf } from '../../engine/budget/session';

export type DemoPhone = ReturnType<typeof createDemoEnv>;
export type Device = DemoPhone['device'];

/** A fresh demo budget and its device, as main.tsx makes them from the browser. */
export function demoPhone(phone: DemoPhone = createDemoEnv()): { budgets: Budgets; device: Device } {
  return { budgets: createBudgets(phone.env), device: phone.device };
}

/** A fresh demo budget, as main.tsx makes the real one. */
export function demoBudgets(): Budgets {
  return createBudgets(createDemoEnv().env);
}

/**
 * Waits until the open budget is read and its first sync is over, the state the e2e checks start from, so a story's first
 * frame is the budget and not the loading card. Fails after `timeout` ms with the status it was left in.
 */
export async function ready(budgets: Budgets, timeout = 15_000): Promise<Budgets> {
  const settled = () => {
    const v = budgets.opened().view();
    return v.loaded && v.status.kind !== 'syncing' && v.status.kind !== 'idle';
  };
  if (settled()) return budgets;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`the demo budget did not settle: ${JSON.stringify(budgets.opened().view().status)}`));
    }, timeout);
    const stop = budgets.watch(() => {
      if (!settled()) return;
      clearTimeout(timer);
      stop();
      resolve();
    });
  });
  return budgets;
}

/** A sync a minute before the screen is drawn: fresh, so the line under the month shows the problem, not the numbers' age (sync-line.ts STALE_MS). */
const JUST = Date.now() - 60_000;

/** The sync states a screen draws, as src/engine/budget/session/upload.ts sets them; the budget under them is the same. */
export const SYNC_STATES = {
  idle: { kind: 'idle', problem: null, lastSync: null },
  syncing: { kind: 'syncing', problem: null, lastSync: null },
  synced: { kind: 'ok', problem: null, lastSync: JUST },
  offline: { kind: 'error', problem: { kind: 'offline' }, lastSync: JUST },
  otherTab: { kind: 'waiting', problem: { kind: 'other-tab' }, lastSync: JUST },
  stillWaiting: { kind: 'error', problem: { kind: 'still-waiting' }, lastSync: JUST },
  notSaved: { kind: 'error', problem: { kind: 'not-saved', reason: 'QuotaExceededError' }, lastSync: JUST },
  signedOut: { kind: 'error', problem: { kind: 'signed-out', detail: 'expired_access_token' }, lastSync: JUST },
  conflict: { kind: 'error', problem: { kind: 'conflict', detail: 'path/conflict/file/' }, lastSync: JUST },
  failed: { kind: 'error', problem: { kind: 'failed', reason: 'Failed to fetch' }, lastSync: JUST },
} satisfies Record<string, Status>;

type View = ReturnType<ReturnType<Budgets['opened']>['view']>;

/**
 * The same budgets, with the open budget's view drawn through `show`. Only the view differs: every change and read
 * still goes to the real budget. A view is wrapped once, so it keeps the identity the screens compare.
 */
export function withView(budgets: Budgets, show: (v: View) => View): Budgets {
  const views = new WeakMap<object, View>();
  const wrapped = new WeakMap<object, ReturnType<Budgets['opened']>>();
  const opened = () => {
    const open = budgets.opened();
    let o = wrapped.get(open);
    if (!o) {
      o = {
        ...open,
        view: () => {
          const v = open.view();
          const shown = views.get(v) ?? show(v);
          views.set(v, shown);
          return shown;
        },
      };
      wrapped.set(open, o);
    }
    return o;
  };
  return { ...budgets, opened };
}

/** The same budgets, with the open budget's view showing `status` instead of its own. */
export const withStatus = (budgets: Budgets, status: Status): Budgets => withView(budgets, (v) => ({ ...v, status }));

/**
 * The same budgets, their open budget still loading: the first moment after the app opens it. The view is the one the
 * engine makes before the budget's files are read (view-of.ts, synced null): no months, accounts or categories yet, so
 * the screens draw what the app really shows then, not the loaded budget with a flag turned off.
 */
export const withLoading = (budgets: Budgets): Budgets =>
  withView(budgets, (v) => ({
    ...v,
    ...viewOf({
      path: v.path,
      name: v.name,
      synced: null,
      rec: null,
      defaultAccount: v.defaultAccount,
      status: v.status,
      today: v.today,
      device: v.device,
      earlier: v.earlierChanges,
      waitingElsewhere: v.waitingElsewhere,
    }),
    status: v.status,
    devices: v.devices,
    history: v.history,
  }));
