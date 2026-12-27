// A first open's outline: the budget's categories as its full file lists them, before the diffs after it are in, so the
// phone can draw the budget's own rows (no figures) while they download. Names and order only: nothing here is a figure,
// and the real list replaces it once the read is done. The order and rules are readBudget's own (view.ts categoryListsOf).
import type { Rules } from '../../core/math';
import type { Entity } from '../../sync';
import type { Outline } from '../model';
import { categoryListsOf } from './view';

export function outlineOf(entities: ReadonlyMap<string, Entity>, rules: Rules): Outline {
  const kinds = new Map<unknown, Entity[]>();
  for (const e of entities.values()) {
    if (e.isTombstone) continue;
    const list = kinds.get(e.entityType);
    if (list) list.push(e);
    else kinds.set(e.entityType, [e]);
  }
  const { categories, hiddenCategories } = categoryListsOf((type) => kinds.get(type) ?? [], rules);
  return { categories, hiddenCategories, rules };
}
