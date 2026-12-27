// Each budget's entities as the last sync left them, kept for the screens. A snapshot from the phone's storage fills an
// empty cache, but never replaces what a sync from the same point already gave, and never arrives after a sign-out.
import { describe, expect, it, vi } from 'vitest';
import { createSyncedCache } from '../../src/engine/budget/session/synced-cache';
import type { Entity } from '../../src/engine/sync';

const entity = (entityId: string) => ({ entityId }) as Entity;
/** Lets the promises a load started have run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(snapshot: { load: (at: string) => Promise<Entity[] | null> }) {
  const state = { lastSync: 5 as number | null, generation: 0 };
  const emit = vi.fn();
  const cache = createSyncedCache({
    snapshot: { load: snapshot.load, save: async () => undefined },
    lastSyncAt: () => state.lastSync,
    generation: () => state.generation,
    emit,
  });
  return { cache, state, emit };
}

describe('the entities of each budget as last synced', () => {
  it('takes the snapshot when nothing is cached yet', async () => {
    const { cache } = setup({ load: async () => [entity('A1')] });
    cache.load('/A');
    await settle();
    expect([...cache.entities('/A')!.keys()]).toEqual(['A1']);
  });

  it('keeps what is cached when it is from the same sync as the snapshot', async () => {
    const { cache, state } = setup({ load: async () => [entity('A1')] });
    cache.keep('/A', state.lastSync, [['A2', entity('A2')]]);
    cache.load('/A');
    await settle();
    expect([...cache.entities('/A')!.keys()]).toEqual(['A2']);
  });

  it('takes the snapshot when what is cached is from another sync', async () => {
    const { cache, state } = setup({ load: async () => [entity('A1')] });
    cache.keep('/A', 4, [['A2', entity('A2')]]);
    cache.load('/A');
    await settle();
    expect(state.lastSync).toBe(5);
    expect([...cache.entities('/A')!.keys()]).toEqual(['A1']);
  });

  it('ignores a snapshot that arrives after the sign-out generation changed', async () => {
    let arrive: () => void = () => undefined;
    const { cache, state } = setup({ load: () => new Promise((resolve) => (arrive = () => resolve([entity('A1')]))) });
    cache.load('/A');
    state.generation++;
    arrive();
    await settle();
    expect(cache.entities('/A')).toBeNull();
  });

  it('ignores a snapshot that fails to load, without throwing', async () => {
    const { cache } = setup({ load: async () => Promise.reject(new Error('no storage')) });
    expect(() => cache.load('/A')).not.toThrow();
    await settle();
    expect(cache.entities('/A')).toBeNull();
  });

  it('tells the watchers of the budget when it keeps entities, and forgets them all on clear', () => {
    const { cache, emit } = setup({ load: async () => null });
    cache.keep('/A', 5, [['A1', entity('A1')]]);
    expect(emit).toHaveBeenCalledWith('/A');
    cache.clear();
    expect(cache.entities('/A')).toBeNull();
  });
});
