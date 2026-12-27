// What happens when two versions of one entity meet: the decision, and the two ways of combining their properties.
import { isTombstone, stampOf, type Entity } from './model';
import { compareDeviceIds, compareVersions, parseVV, type VV } from './vv';

export type ConflictRule = 'both-resolved' | 'tombstone' | 'device-order';
export type Meeting =
  | { kind: 'incoming-newer' }
  | { kind: 'local-newer' }
  | { kind: 'conflict'; localWins: boolean; rule: ConflictRule };

/** What the entity's writer had seen. `holder` is the knowledge of the budget or diffs it sits in, for one that doesn't say. */
export function knowledgeOf(entity: Entity, holder: VV | null): VV {
  const knowledge = parseVV(entity.madeWithKnowledge as string | null | undefined) ?? holder;
  if (!knowledge) throw new Error(`Nothing says what the writer of entity ${entity.entityId} had seen`);
  return knowledge;
}

/** -1 when the incoming one is newer, 1 when the held one is, 0 when they are concurrent. */
export function compareEntities(held: Entity, heldIn: VV | null, incoming: Entity, incomingIn: VV | null): -1 | 0 | 1 {
  return compareVersions(
    stampOf(held),
    knowledgeOf(held, heldIn),
    stampOf(incoming),
    knowledgeOf(incoming, incomingIn),
  );
}

export function decideMeeting(local: Entity, budget: VV | null, incoming: Entity, diffs: VV | null): Meeting {
  const order = compareEntities(local, budget, incoming, diffs);
  if (order < 0) return { kind: 'incoming-newer' };
  if (order > 0) return { kind: 'local-newer' };
  return { kind: 'conflict', ...settleConflict(local, incoming) };
}

/** Looks only at the two versions, never at which side is ours: every device must pick the same one. */
function settleConflict(local: Entity, incoming: Entity): { localWins: boolean; rule: ConflictRule } {
  if (local.isResolvedConflict && incoming.isResolvedConflict) {
    return { localWins: comesFirst(local, incoming), rule: 'both-resolved' };
  }
  if (isTombstone(local) !== isTombstone(incoming)) return { localWins: isTombstone(local), rule: 'tombstone' };
  return { localWins: comesFirst(local, incoming), rule: 'device-order' };
}

function comesFirst(local: Entity, incoming: Entity): boolean {
  const a = stampOf(local);
  const b = stampOf(incoming);
  // Two of one device's own changes are concurrent only when two devices came to share an id: the incoming one is taken.
  return compareDeviceIds(a.device, b.device) < 0;
}

/**
 * Writes `source`'s properties over `target`'s; those it doesn't have stay. Undefined counts as not having it, since a
 * file can't hold it: writing it here would make this device differ from all others.
 */
export function overlay(target: Entity, source: Partial<Entity>): void {
  for (const key of Object.keys(source)) {
    if (key !== 'entityId' && source[key] !== undefined) target[key] = source[key];
  }
}

/** Makes `target` hold exactly what `contents` does, staying the same object for whoever holds it. */
export function replaceContents(target: Entity, contents: Entity): void {
  for (const key of Object.keys(target)) if (!(key in contents)) delete target[key];
  Object.assign(target, contents);
}
