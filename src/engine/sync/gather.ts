// Before anything is written: which diffs can be taken in, and which versions they bring.
import { splitOffChildLists, type FoundList } from './children';
import type { DiffName, SyncDiff } from './formats';
import { compareEntities } from './merge';
import { compareDataVersions, type Entity } from './model';
import { dominates, formatVV, join, type VV } from './vv';

export interface PlanInput<T> {
  name: DiffName;
  ref: T;
}

export function planImport<T>(
  knowledge: VV,
  candidates: PlanInput<T>[],
): { canImport: PlanInput<T>[]; cantImport: PlanInput<T>[]; alreadyKnown: PlanInput<T>[] } {
  const canImport: PlanInput<T>[] = [];
  const alreadyKnown: PlanInput<T>[] = [];
  let waiting: PlanInput<T>[] = [];
  for (const candidate of candidates) {
    (dominates(knowledge, candidate.name.end) ? alreadyKnown : waiting).push(candidate);
  }
  let known = knowledge;
  let added = true;
  while (added) {
    added = false;
    const stillWaiting: PlanInput<T>[] = [];
    for (const candidate of waiting) {
      if (dominates(known, candidate.name.start)) {
        canImport.push(candidate);
        known = join(known, candidate.name.end);
        added = true;
      } else {
        stillWaiting.push(candidate);
      }
    }
    waiting = stillWaiting;
  }
  return { canImport, cantImport: waiting, alreadyKnown };
}

export function highestDataVersion(versions: (string | null)[]): string | null {
  return versions.reduce((highest, v) => (compareDataVersions(v, highest) > 0 ? v : highest), null);
}

/** One version of an entity as a diff brought it: a copy, so the diff stays as it was read. */
export interface Arrival {
  entity: Entity;
  lists: FoundList[];
}

export interface Gathered {
  /** By entity, in the order each first arrived: the versions left to settle. */
  versions: Map<string, Arrival[]>;
  /** What is known once all the diffs are in. */
  end: Map<string, number>;
}

export function gatherDiffs(diffs: SyncDiff[]): Gathered {
  const end = diffs.reduce((all, diff) => join(all, diff.endVersion), new Map<string, number>());
  const versions = new Map<string, Arrival[]>();
  for (const diff of diffs) {
    const diffEnd = formatVV(diff.endVersion);
    for (const item of diff.items) {
      requireId(item, diff);
      const arrival = splitOffChildLists(item);
      arrival.entity.madeWithKnowledge ||= diffEnd;
      for (const child of arrival.lists.flatMap((list) => list.children)) requireId(child, diff);
      const kept = versions.get(item.entityId);
      versions.set(item.entityId, kept ? admit(kept, arrival, end) : [arrival]);
    }
  }
  return { versions, end };
}

function requireId(item: Entity, diff: SyncDiff): void {
  if (!item.entityId) {
    throw new Error(
      `An item without an entityId in the diff of ${diff.shortDeviceId} ending ${formatVV(diff.endVersion)}`,
    );
  }
}

/** The kept versions once a newcomer has met each of them. */
function admit(kept: Arrival[], newcomer: Arrival, end: VV): Arrival[] {
  const orders = kept.map((k) => compareEntities(k.entity, end, newcomer.entity, end));
  if (orders.every((order) => order === 1)) return kept;
  return [...kept.filter((_, i) => orders[i] !== -1), newcomer];
}
