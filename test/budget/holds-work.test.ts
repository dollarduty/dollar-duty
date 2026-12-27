// Whether a phone keeps anything worth protecting (holdsWork): a budget open, or a change record waiting to upload, and
// nothing when the storage cannot be read. The browser asks this before it asks the browser to keep the storage.
import { describe, expect, it } from 'vitest';
import { budgetKeys, holdsWork, type StorageLike } from '../../src/engine/budget/session/journal';

const keys = budgetKeys();

function memory(initial: Record<string, string> = {}): StorageLike {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => void kept.set(k, v),
    removeItem: (k) => void kept.delete(k),
  };
}

describe('holdsWork', () => {
  it('holds nothing on a phone with no budget and no change', () => {
    expect(holdsWork(memory())).toBe(false);
    expect(holdsWork(memory({ [keys.devices]: '{}' }))).toBe(false);
  });

  it('holds work once a budget is open', () => {
    expect(holdsWork(memory({ [keys.open]: '/YNAB/Two.ynab4' }))).toBe(true);
  });

  it('holds work while a budget record is listed as waiting', () => {
    const storage = memory({
      [keys.phones]: JSON.stringify(['/YNAB/Two.ynab4']),
      [keys.phone('/YNAB/Two.ynab4')]: '{}',
    });
    expect(holdsWork(storage)).toBe(true);
  });

  it('holds nothing when the storage cannot be read', () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(holdsWork(blocked)).toBe(false);
  });
});
