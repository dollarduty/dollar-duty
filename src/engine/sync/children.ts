// Children kept as entities of their own: finding the list a child belongs to, and lists wrongly held inside a parent.
import { childlessKey, SEPARATE_CHILDREN, type Entity } from './model';

type ListSpec = (typeof SEPARATE_CHILDREN)[string][number];
/** A child list that a diff held inside the parent. */
export interface FoundList {
  spec: ListSpec;
  children: Entity[];
}

const NO_LISTS: ListSpec[] = [];
const listsOf = (entity: Entity): ListSpec[] => SEPARATE_CHILDREN[entity.entityType] ?? NO_LISTS;

const LIST_BY_CHILD_TYPE = new Map<string, ListSpec>(
  Object.values(SEPARATE_CHILDREN)
    .flat()
    .map((spec) => [spec.childType, spec]),
);

/** The `childless` key of the list this entity is in, or null when it is in none. */
export function listHolding(entity: Entity): string | null {
  const spec = LIST_BY_CHILD_TYPE.get(entity.entityType);
  const parentId = spec && entity[spec.parentKey];
  return spec && typeof parentId === 'string' && parentId ? childlessKey(parentId, spec.property) : null;
}

/** A copy of the entity without its separate child lists, and those lists. A null one is a list of none. */
export function splitOffChildLists(entity: Entity): { entity: Entity; lists: FoundList[] } {
  const copy = { ...entity };
  const lists: FoundList[] = [];
  for (const spec of listsOf(entity)) {
    const children = copy[spec.property];
    delete copy[spec.property];
    if (children !== undefined) lists.push({ spec, children: Array.isArray(children) ? (children as Entity[]) : [] });
  }
  return { entity: copy, lists };
}
