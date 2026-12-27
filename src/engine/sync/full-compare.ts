// Two full files compared as written (Budget.yfull, or the budget file inside a .y4backup). Used by the judges and by
// the full file Dollar Duty writes (snapshot.ts), which checks itself against the same rule before desktop can load it.

import { type Entity, NOT_WRITTEN_IF_FALSY } from './model';

/** A category's `cachedBalance`, which no desktop code sets: NaN (written null) in a category made this session, 0 in one read from a file. */
const DERIVED_FIELDS = new Set(['cachedBalance']);

const isEntity = (x: unknown): x is Entity => !!x && typeof x === 'object' && 'entityId' in x;

const sorted = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(sorted)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([k]) => !DERIVED_FIELDS.has(k))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, v]) => [k, sorted(v)]),
        )
      : x;

const nestSorted = (e: Entity): Entity => {
  const out: Entity = { ...e };
  for (const [k, v] of Object.entries(out))
    if (Array.isArray(v) && v.every(isEntity))
      out[k] = [...(v as Entity[])].sort((a, b) => (a.entityId < b.entityId ? -1 : 1)).map(nestSorted);
  return out;
};

/**
 * A full file as written: each root list's entities by id with their nested children, and every other root key under
 * its name. Nothing is normalised: a field that is there in one file and not in the other, or null in one and absent
 * in the other, differs. Only the order of lists is left out, and DERIVED_FIELDS.
 */
export function fullFileById(text: string): Map<string, unknown> {
  const root = JSON.parse(text) as Record<string, unknown>;
  const out = new Map<string, unknown>();
  for (const [key, value] of Object.entries(root)) {
    if (Array.isArray(value) && value.every(isEntity)) {
      // An empty list still counts as a root key.
      out.set(`root:${key}`, value.length);
      for (const e of value as Entity[]) out.set(e.entityId, sorted(nestSorted(e)));
    } else out.set(`root:${key}`, sorted(value));
  }
  return out;
}

/** The entity ids and root keys where two full files differ as written (`fullFileById`); none when they are the same file but for order. */
export function compareFullFiles(left: string, right: string): string[] {
  const a = fullFileById(left);
  const b = fullFileById(right);
  const out: string[] = [];
  for (const [id, x] of a) if (!b.has(id) || JSON.stringify(x) !== JSON.stringify(b.get(id))) out.push(id);
  for (const id of b.keys()) if (!a.has(id)) out.push(id);
  return out;
}

/** An entity as desktop would have it after a full file round trip: without the fields a full file leaves out when falsy, at any depth, nor `undefined` ones. */
const asWritten = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(asWritten)
    : x && typeof x === 'object'
      ? sorted(
          Object.fromEntries(
            Object.entries(x)
              .filter(([k, v]) => v !== undefined && !(NOT_WRITTEN_IF_FALSY.has(k) && !v))
              .map(([k, v]) => [k, asWritten(v)]),
          ),
        )
      : x;

/**
 * The entity ids where two flat entity maps (Replica.entities, Snapshot.entities) differ once each is as a full file
 * holds it (`asWritten`): what a device loading from one would have that the other doesn't.
 */
export function compareEntities(left: ReadonlyMap<string, Entity>, right: ReadonlyMap<string, Entity>): string[] {
  const out: string[] = [];
  for (const [id, l] of left) {
    const r = right.get(id);
    if (!r || JSON.stringify(asWritten(l)) !== JSON.stringify(asWritten(r))) out.push(id);
  }
  for (const id of right.keys()) if (!left.has(id)) out.push(id);
  return out;
}
