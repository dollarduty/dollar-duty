// What an IndexedDB database holds, read straight from the store: the way a later launch, or another copy of the
// app, finds it. The tests use it to check the stored format, not only the wrapper that writes it.
export function rawGet(factory: IDBFactory, db: string, store: string, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const open = factory.open(db, 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const d = open.result;
      const req = d.transaction(store, 'readonly').objectStore(store).get(key);
      req.onsuccess = () => {
        d.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    };
  });
}
