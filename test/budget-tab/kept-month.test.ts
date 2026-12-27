// The month last used is there when the app opens again, whichever view it was used in; the current month is not pinned.
import { describe, expect, it } from 'vitest';
import { keepMonth, keptMonths } from '../../src/engine/prefs/kept-month';
import { createSettings } from '../../src/engine/prefs';
import { createUiMemory } from '../../src/ui/context/ui-memory';
import { lastMonth } from '../../src/ui/context/kept-month';

const store = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};
const open = (storage: ReturnType<typeof store>) =>
  createSettings(storage as never, { prefix: 'dd.', defaultAppKey: '' } as never);

describe('the month last used', () => {
  it('is there for a new session, for its own budget only', () => {
    const storage = store();
    keepMonth(open(storage), '/a', '2026-10', '2026-12');
    expect(lastMonth(createUiMemory(), open(storage), '/a')).toBe('2026-10');
    expect(lastMonth(createUiMemory(), open(storage), '/b')).toBeNull();
  });

  it('is nothing when it was the current month, so the next month opens on itself', () => {
    const storage = store();
    keepMonth(open(storage), '/a', '2026-10', '2026-12');
    keepMonth(open(storage), '/a', '2026-12', '2026-12');
    expect(keptMonths(open(storage))).toEqual({});
  });

  it('gives way to the month picked in this session', () => {
    const storage = store();
    keepMonth(open(storage), '/a', '2026-10', '2026-12');
    const memory = createUiMemory();
    memory.pickedMonth.set('/a', '2026-11');
    expect(lastMonth(memory, open(storage), '/a')).toBe('2026-11');
  });
});
