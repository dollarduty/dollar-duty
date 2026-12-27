// Entity-by-entity comparison of two replicas' state, in the form the files define it.

import { DERIVED_FIELDS, type Entity, normalize } from './ynab4-files';

export interface StateDiff {
  onlyLeft: string[];
  onlyRight: string[];
  differing: { entityId: string; entityType: string; fields: Record<string, [unknown, unknown]> }[];
  /** Derived fields (budget-math caches) that differ; reported, not counted as divergence. */
  derivedDiffering: number;
  compared: number;
}

export function compareStates(left: ReadonlyMap<string, Entity>, right: ReadonlyMap<string, Entity>): StateDiff {
  const out: StateDiff = { onlyLeft: [], onlyRight: [], differing: [], derivedDiffering: 0, compared: 0 };
  for (const [id, l] of left) {
    const r = right.get(id);
    if (!r) {
      out.onlyLeft.push(id);
      continue;
    }
    out.compared++;
    const a = normalize(l);
    const b = normalize(r);
    const fields: Record<string, [unknown, unknown]> = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) fields[k] = [a[k], b[k]];
    }
    if (Object.keys(fields).length) out.differing.push({ entityId: id, entityType: l.entityType, fields });
    for (const k of DERIVED_FIELDS)
      if (k in l && k in r && JSON.stringify(l[k]) !== JSON.stringify(r[k])) out.derivedDiffering++;
  }
  for (const id of right.keys()) if (!left.has(id)) out.onlyRight.push(id);
  return out;
}

export function isClean(d: StateDiff): boolean {
  return !d.onlyLeft.length && !d.onlyRight.length && !d.differing.length;
}

export { compareFullFiles, fullFileById } from '../../src/engine/sync/full-compare';
