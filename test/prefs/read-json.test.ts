// The one reader of JSON kept in a key-value port (src/engine/prefs readJSON), and the settings that read through it: what
// comes back for a key that is missing, empty, unreadable, or holds a value that is not an object.
import { describe, expect, it } from 'vitest';
import { createSettings } from '../../src/engine/prefs';
import { type KeyValue, readJSON } from '../../src/engine/kv';

/** A key-value port over a Map, starting from what it is given. */
function memoryKeyValue(initial: Record<string, string> = {}): KeyValue {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  };
}

const throwing: KeyValue = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => undefined,
  removeItem: () => undefined,
};

describe('readJSON', () => {
  it('reads back a value that was kept as JSON', () => {
    expect(readJSON(memoryKeyValue({ k: '{"a":1}' }), 'k', null)).toEqual({ a: 1 });
  });

  it('gives the fallback for a key that is missing or empty', () => {
    expect(readJSON(memoryKeyValue(), 'k', 'fallback')).toBe('fallback');
    expect(readJSON(memoryKeyValue({ k: '' }), 'k', 'fallback')).toBe('fallback');
  });

  it('gives the fallback for text that is not JSON', () => {
    expect(readJSON(memoryKeyValue({ k: '{not json' }), 'k', 'fallback')).toBe('fallback');
  });

  it('gives the fallback when the storage cannot be read', () => {
    expect(readJSON(throwing, 'k', 'fallback')).toBe('fallback');
  });

  it('gives null when the stored value is the JSON null, not the fallback', () => {
    expect(readJSON<unknown>(memoryKeyValue({ k: 'null' }), 'k', 'fallback')).toBeNull();
  });
});

describe('the settings read through readJSON', () => {
  it('keeps the defaults when the stored settings are the JSON null', () => {
    const plain = createSettings(memoryKeyValue(), { prefix: 'p.', defaultAppKey: '' }).prefs.get();
    const stored = createSettings(memoryKeyValue({ 'p.settings': 'null' }), {
      prefix: 'p.',
      defaultAppKey: '',
    }).prefs.get();
    expect(stored).toEqual(plain);
  });

  it('keeps the defaults when the storage cannot be read at all', () => {
    const plain = createSettings(memoryKeyValue(), { prefix: 'p.', defaultAppKey: '' }).prefs.get();
    expect(createSettings(throwing, { prefix: 'p.', defaultAppKey: '' }).prefs.get()).toEqual(plain);
  });
});
