// The memory key-value port the demo keeps its settings and budget state in: it behaves like localStorage for the
// three calls the app makes, and starts empty (or from what it is given) on each creation.
import { describe, expect, it } from 'vitest';
import { memoryKeyValue } from '../../src/engine/kv';

describe('a memory key-value port', () => {
  it('reads back what was written, and null for what was never written or was removed', () => {
    const kv = memoryKeyValue();
    expect(kv.getItem('a')).toBeNull();
    kv.setItem('a', '1');
    expect(kv.getItem('a')).toBe('1');
    kv.removeItem('a');
    expect(kv.getItem('a')).toBeNull();
  });

  it('starts from the values it is given', () => {
    expect(memoryKeyValue({ open: '/YNAB/x.ynab4' }).getItem('open')).toBe('/YNAB/x.ynab4');
  });

  it('keeps nothing between two ports', () => {
    memoryKeyValue().setItem('k', 'v');
    expect(memoryKeyValue().getItem('k')).toBeNull();
  });
});
