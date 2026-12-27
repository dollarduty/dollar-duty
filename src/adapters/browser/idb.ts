/** A database this app keeps: its name, its version and every store in it. */
export interface IdbSchema {
  name: string;
  version: number;
  stores: readonly string[];
}

/**
 * Every IndexedDB database the app opens, with its version and stores in one place. Adding a store means listing it
 * here and raising that database's version; the upgrade creates whatever store is missing and keeps the rest.
 */
export const DATABASES = {
  /** Each budget's entities between launches (index.ts). */
  budgets: { name: 'dollar-duty', version: 1, stores: ['budgets'] },
  /** What the last launch downloaded from Dropbox (dropbox.ts). */
  dropbox: { name: 'dollar-duty-dropbox', version: 1, stores: ['files'] },
} as const satisfies Record<string, IdbSchema>;

/** Runs one request against one object store of an IndexedDB database, opened on first use. */
export type IdbRun = <T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) => Promise<T | null>;

/**
 * The store `store` of database `db`, as a `run` that resolves to what the request gives, or null. Where the
 * database can't be opened or used (no IndexedDB, a private window), every request gives null and nothing is kept.
 * `resolveWhenBlocked` treats a blocked open as unusable too; without it a blocked open is left pending, as it was.
 */
export function idbStore(
  factory: () => IDBFactory | undefined,
  db: IdbSchema,
  store: string,
  { resolveWhenBlocked = false }: { resolveWhenBlocked?: boolean } = {},
): IdbRun {
  const opened = new Promise<IDBDatabase | null>((resolve) => {
    const f = factory();
    if (!f) return resolve(null);
    try {
      const req = f.open(db.name, db.version);
      req.onupgradeneeded = () => {
        for (const s of db.stores) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => {
        // A newer build in another tab is upgrading: let it. This tab's later requests then give null, as with no cache.
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
      if (resolveWhenBlocked) req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) =>
    opened.then(
      (d) =>
        new Promise<T | null>((resolve) => {
          if (!d) return resolve(null);
          try {
            const req = op(d.transaction(store, mode).objectStore(store));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        }),
    );
}
