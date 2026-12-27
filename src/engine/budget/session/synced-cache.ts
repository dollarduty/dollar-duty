// Each budget's entities as the last sync left them, for the screens to show. The phone may forget them: losing them only
// costs a download. A snapshot from the phone's storage fills an empty cache, and never replaces what a sync from the same
// point already gave, nor arrives after a sign-out.
import type { Env } from './types';
import type { Entity } from '../../sync';

/** The entities of each budget as last synced, and which sync they are from. */
export function createSyncedCache(deps: {
  snapshot: Env['snapshot'];
  /** When the budget's last sync finished, as the phone's record says; null before the first. */
  lastSyncAt: (at: string) => number | null;
  /** How often the tab has signed out: a snapshot loaded before one is not kept. */
  generation: () => number;
  emit: (budget: string) => void;
}) {
  const synced = new Map<string, { from: number | null; entities: Map<string, Entity> }>();
  const keep = (at: string, from: number | null, list: Iterable<[string, Entity]>) => {
    synced.set(at, { from, entities: new Map(list) });
    deps.emit(at);
  };
  return {
    /** The budget's entities as last synced; null when they are not kept. */
    entities: (at: string): ReadonlyMap<string, Entity> | null => synced.get(at)?.entities ?? null,
    /** Keeps `list` as the entities of `at`, from the sync that finished at `from`, and tells the watchers of it. */
    keep,
    /** Fills `at` from the snapshot, unless it already holds one from the same sync or a sign-out came meanwhile. */
    load(at: string) {
      // The generation is taken now, as the load is asked for: a sign-out after this call makes the snapshot stale.
      const generation = deps.generation();
      void deps.snapshot.load(at).then(
        (kept) => {
          const have = synced.get(at);
          if (generation === deps.generation() && kept && (!have || have.from !== deps.lastSyncAt(at)))
            keep(
              at,
              deps.lastSyncAt(at),
              kept.map((e) => [e.entityId, e]),
            );
        },
        () => undefined,
      );
    },
    /** The budget at `from` is at `to` now (renamed): its entities go with it. */
    move(from: string, to: string) {
      const had = synced.get(from);
      synced.delete(from);
      if (had) synced.set(to, had);
    },
    /** Forgets one budget's entities (deleted). */
    drop: (at: string) => synced.delete(at),
    /** Forgets every budget's entities. */
    clear: () => synced.clear(),
  };
}
