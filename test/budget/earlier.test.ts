// What an earlier version left on the phone, counted and discarded through createEarlier, with the journal as the
// earlier version kept it: unprefixed keys, as the journal reads them.
import { describe, expect, it, vi } from 'vitest';
import { createEarlier } from '../../src/engine/budget/session/earlier';
import { memoryKeyValue } from '../../src/engine/kv';

const txn = { payee: 'Corner shop', amount: -4 };

describe('createEarlier', () => {
  it('counts nothing when an earlier version left nothing unsent', () => {
    const emit = vi.fn();
    const earlier = createEarlier(memoryKeyValue(), emit);
    expect(earlier.count()).toBe(0);
  });

  it('counts an unsent change an earlier version left, and discarding it clears the count and tells once', () => {
    const journal = memoryKeyValue({ queue: JSON.stringify([txn]) });
    const emit = vi.fn();
    const earlier = createEarlier(journal, emit);
    expect(earlier.count()).toBe(1);
    earlier.discard();
    expect(earlier.count()).toBe(0);
    expect(journal.getItem('queue')).toBeNull();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(null);
  });
});
