// Signing out leaves nothing of this app in the browser: the Dropbox token, what waits to sync, the budgets' copies, the
// downloads, the settings and the views' choices. Every key this app writes starts with one of KEY_PREFIXES, so another
// app on the same origin (a dev server's localhost) keeps its own. One thing stays: which device this browser is in each
// budget (E2), so signing back in resumes that device instead of leaving a dead one in the budget at every sign-out.
// It is safe with any account: the sync finds this browser's device by GUID in the budget's folder, and a folder that
// has no such device gets a new one (sync/exchange.ts).
import { budgetKeys } from '../../engine/budget/session';
import { STORAGE_PREFIX } from './config';
import { DATABASES } from './idb';

/** What every key this app keeps in localStorage or sessionStorage starts with. */
export const KEY_PREFIXES = ['dollar-duty', 'dd.'] as const;

/** The keys signing out keeps: this browser's device identity in each budget. */
export const KEPT_KEYS: readonly string[] = [`${STORAGE_PREFIX}${budgetKeys().devices}`];

type Keys = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/** How long a database that will not close (another tab of an older build) may hold up the sign-out. */
const DELETE_WAIT = 3000;

function dropKeys(storage: Keys | undefined): void {
  if (!storage) return;
  const mine: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && KEY_PREFIXES.some((p) => k.startsWith(p)) && !KEPT_KEYS.includes(k)) mine.push(k);
  }
  for (const k of mine) storage.removeItem(k);
}

/** Deletes one database. Each tab's open connection closes when asked (idb.ts onversionchange), so it is not blocked for long. */
function dropDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, DELETE_WAIT);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      const req = factory.deleteDatabase(name);
      req.onsuccess = done;
      req.onerror = done;
    } catch {
      done();
    }
  });
}

/** Removes everything this app keeps in this browser. A storage the browser refuses (a private window) holds nothing to remove. */
export async function wipeBrowser({
  local = safe(() => globalThis.localStorage),
  session = safe(() => globalThis.sessionStorage),
  idb = safe(() => globalThis.indexedDB),
}: {
  local?: Keys;
  session?: Keys;
  idb?: IDBFactory;
} = {}): Promise<void> {
  dropKeys(local);
  dropKeys(session);
  if (idb) await Promise.all(Object.values(DATABASES).map((d) => dropDatabase(idb, d.name)));
}

function safe<T>(get: () => T): T | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}
