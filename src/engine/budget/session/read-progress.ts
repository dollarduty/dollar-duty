// How far a sync is in reading a budget, on its status, for the screen to show. Only for a budget this phone has no copy
// of yet: a later sync reads its copy at once.
import type { Entity } from '../../sync';
import type { Desk } from './desk';
import { outlineOf } from '../view';
import type { ReadProgress } from './send';
import type { Outline } from '../model';
import type { SyncProgress } from './types';

/** How often a first read's progress is put on the budget's status, at most; its last diff always is. */
const PROGRESS_EVERY_MS = 150;

export function createReadProgress({ env, read, statuses, synced }: Desk) {
  let last = Number.NEGATIVE_INFINITY;
  // The full file's categories, listed once per file read: every diff's progress names the same one.
  let outlined: { from: ReadonlyMap<string, Entity>; outline: Outline } | null = null;
  return (at: string, got: ReadProgress) => {
    if (synced.entities(at)) return;
    const now = env.clock();
    const final = got.step === 'read' || got.done === got.total;
    if (!final && now - last < PROGRESS_EVERY_MS && now >= last) return;
    last = now;
    let progress: SyncProgress = { step: 'read' };
    if (got.step === 'changes') {
      const { from, ...counts } = got;
      if (from && outlined?.from !== from) outlined = { from, outline: outlineOf(from, read(at).rules ?? 'ynab4') };
      progress = { ...counts, ...(from && outlined && { outline: outlined.outline }) };
    }
    statuses.set(at, { kind: 'syncing', problem: null, progress });
  };
}
