// Signing out empties this browser of the app (src/adapters/browser/wipe.ts): its keys, its session keys and both
// IndexedDB databases, even while this tab still holds them open, and nothing of another app on the same origin.
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASES, idbStore } from '../../src/adapters/browser/idb';
import { wipeBrowser } from '../../src/adapters/browser/wipe';

function memoryStorage(entries: Record<string, string>) {
  const m = new Map(Object.entries(entries));
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    keys: () => [...m.keys()].sort(),
  };
}

const names = async (f: IDBFactory) => (await f.databases()).map((d) => d.name).sort();

describe('forgetting this browser on sign-out', () => {
  beforeEach(() => vi.useRealTimers());

  it("removes every key the app keeps, and keeps another app's", async () => {
    const local = memoryStorage({
      'dollar-duty.dropbox.token': 't',
      'dollar-duty.appearance': 'dark',
      'dollar-duty.budget./YNAB/Home.records': '[]',
      'dd.view': 'desktop',
      'dd.desktop.sidebarRail': '1',
      'other-app.token': 'keep',
    });
    const session = memoryStorage({ 'dollar-duty.dropbox.verifier': 'v', 'dd.desktop.trail': '[]', ddx: 'keep' });
    await wipeBrowser({ local, session, idb: new IDBFactory() });
    expect(local.keys()).toEqual(['other-app.token']);
    expect(session.keys()).toEqual(['ddx']);
  });

  // Which device this browser is in each budget outlives signing out (E2): signing back in resumes that device, rather
  // than leaving a dead one in every YNAB 4 budget per sign-out. A different account's budgets don't have its GUID, so
  // there the sync registers a new device (sync/exchange.ts finds this browser's device by GUID in the folder).
  it('keeps which device this browser is in each budget', async () => {
    const devices = JSON.stringify({ '/YNAB/Home~1.ynab4': { deviceGUID: 'G', shortDeviceId: '1' } });
    const local = memoryStorage({
      'dollar-duty.devices': devices,
      'dollar-duty.dropbox.token': 't',
      'dollar-duty.phones': '[]',
    });
    await wipeBrowser({ local, session: memoryStorage({}), idb: new IDBFactory() });
    expect(local.keys()).toEqual(['dollar-duty.devices']);
  });

  it('deletes both databases, though this tab still has them open', async () => {
    const idb = new IDBFactory();
    await idbStore(
      () => idb,
      DATABASES.budgets,
      'budgets',
    )('readwrite', (s) => s.put([{ entityId: 'A' }], '/YNAB/Home'));
    await idbStore(
      () => idb,
      DATABASES.dropbox,
      'files',
    )('readwrite', (s) => s.put({ rev: '1', text: 'x' }, 'acct\n/YNAB/Home'));
    const other = await new Promise<IDBDatabase>((resolve) => {
      const r = idb.open('other-app', 1);
      r.onsuccess = () => resolve(r.result);
    });
    other.close();
    expect(await names(idb)).toEqual(['dollar-duty', 'dollar-duty-dropbox', 'other-app']);

    await wipeBrowser({ local: memoryStorage({}), session: memoryStorage({}), idb });
    expect(await names(idb)).toEqual(['other-app']);
  });

  it('does nothing where the browser gives no storage', async () => {
    await expect(wipeBrowser({ local: undefined, session: undefined, idb: undefined })).resolves.toBeUndefined();
  });
});
