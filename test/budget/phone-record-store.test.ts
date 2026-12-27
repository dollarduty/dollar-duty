// The phone record store: what this phone keeps of each budget, read and written through a storage it is handed.
import { describe, expect, it } from 'vitest';
import { budgetKeys, phoneRecordStore, type StorageLike } from '../../src/engine/budget/session/journal';

const emptyLog = () => ({ acts: [], steps: [], flight: null, moved: {} });

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const AT = 'budgets/My Budget~ABC.ynab4';
const setup = (storage: StorageLike = memory()) => ({
  storage,
  keys: budgetKeys(),
  store: phoneRecordStore(storage, budgetKeys()),
});

describe('budgetKeys', () => {
  it('puts every key under the prefix, one record per budget path', () => {
    expect(budgetKeys()).toMatchObject({ open: 'open', devices: 'devices', phones: 'phones' });
    expect(budgetKeys().phone(AT)).toBe(`phone:${AT}`);
  });
});

describe('phoneRecordStore', () => {
  it('round-trips a record and lists its budget once', () => {
    const { store, keys } = setup();
    const rec = { log: emptyLog(), told: ['a1'], toldLosses: [], lastAccountId: 'CHK', lastSyncAt: 7, devices: null };
    store.write(AT, rec);
    store.write(AT, rec);
    expect(store.read(AT)).toEqual(rec);
    expect(store.readJSON<string[]>(keys.phones, [])).toEqual([AT]);
  });

  it('keeps what a later version wrote, and writes it back as it was', () => {
    const { store, storage, keys } = setup();
    storage.setItem(keys.phone(AT), JSON.stringify({ log: emptyLog(), futureField: { n: 1 } }));
    store.write(AT, store.read(AT));
    expect(JSON.parse(storage.getItem(keys.phone(AT))!).futureField).toEqual({ n: 1 });
  });

  it('keeps an earlier version’s outbox when this version writes the record, until the person discards it', () => {
    const { store, storage, keys } = setup();
    const outbox = { queue: { transactions: [], budgets: [], edits: [], notes: [] }, history: { entries: [] } };
    storage.setItem(keys.phone(AT), JSON.stringify(outbox));
    store.write(AT, store.read(AT));
    const stored = JSON.parse(storage.getItem(keys.phone(AT))!);
    expect(stored).toMatchObject(outbox);
    expect(stored.log).toEqual(emptyLog());
  });

  it('reads a missing record as the empty record', () => {
    expect(setup().store.read(AT)).toEqual({
      told: [],
      toldLosses: [],
      lastAccountId: null,
      lastSyncAt: null,
      devices: null,
      log: emptyLog(),
    });
  });

  it('reads corrupt JSON as the empty record, and as the fallback for other keys', () => {
    const { store, storage, keys } = setup();
    storage.setItem(keys.phone(AT), '{not json');
    storage.setItem(keys.phones, '[');
    expect(store.read(AT)).toEqual({
      told: [],
      toldLosses: [],
      lastAccountId: null,
      lastSyncAt: null,
      devices: null,
      log: emptyLog(),
    });
    expect(store.readJSON<string[]>(keys.phones, ['x'])).toEqual(['x']);
  });

  it('returns the fallback when the storage itself throws on read', () => {
    const storage = {
      ...memory(),
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(setup(storage).store.readJSON('k', 'fallback')).toBe('fallback');
  });

  it('lets a write that throws reach the caller, and leaves the old record in place', () => {
    const base = memory();
    let full = false;
    const { store } = setup({
      ...base,
      setItem: (k, v) => {
        if (full) throw new DOMException('quota', 'QuotaExceededError');
        base.setItem(k, v);
      },
    });
    const good = { log: emptyLog(), told: [], toldLosses: [], lastAccountId: 'CHK', lastSyncAt: 1, devices: null };
    store.write(AT, good);
    full = true;
    expect(() => store.write(AT, { ...good, lastSyncAt: 2 })).toThrow('quota');
    expect(store.read(AT)).toEqual(good);
  });

  it('has listed the budget by the time its record write throws, as it always did', () => {
    const base = memory();
    const { store, keys } = setup({
      ...base,
      setItem: (k, v) => {
        if (k.includes('phone:')) throw new Error('full');
        base.setItem(k, v);
      },
    });
    expect(() =>
      store.write(AT, {
        log: emptyLog(),
        told: [],
        toldLosses: [],
        lastAccountId: null,
        lastSyncAt: null,
        devices: null,
      }),
    ).toThrow('full');
    expect(store.readJSON<string[]>(keys.phones, [])).toEqual([AT]);
  });
});
