// Where a dragged row or master category lands in the Edit list, worked out from measurements alone: which master
// category and place it would take, where every other row slides to make room, and the change that records it.
// No DOM here, so the arithmetic is checked on its own (test/ui/edit-drag.test.ts).
import type { CategoryGroup } from '../../../engine/budget/model';
import type { Change } from '../../../engine/budget/changes';

/** A master category as laid out: its header's top and height, and each of its rows' heights, rows following the header. */
export interface DragGroup {
  id: string;
  debt: boolean;
  top: number;
  headH: number;
  rows: { id: string; h: number }[];
}

export type DragItem = { kind: 'group'; id: string } | { kind: 'category'; id: string };

/** Where an item would go: a category into `groupId` at `index` among that group's other rows; a group at `index` among the other groups. */
export interface Drop {
  groupId: string;
  index: number;
}

const zoneH = (g: DragGroup) => g.headH + g.rows.reduce((sum, r) => sum + r.h, 0);
const groupOfRow = (groups: DragGroup[], id: string) => groups.find((g) => g.rows.some((r) => r.id === id));

/** The groups as unit-height lines, for a move that has nothing to measure (a step by keyboard or VoiceOver). */
export function unitModel(groups: CategoryGroup[]): DragGroup[] {
  let top = 0;
  return groups.map((g) => {
    const model = { id: g.id, debt: g.debt, top, headH: 1, rows: g.categories.map((c) => ({ id: c.id, h: 1 })) };
    top += zoneH(model);
    return model;
  });
}

/** The place an item held at `center` (list coordinates: a row's middle, a master category's grip) would take. A category stays among the groups of its own kind: Pre-YNAB Debt's keep to it, the others stay out. */
export function dropFor(groups: DragGroup[], item: DragItem, center: number): Drop {
  if (item.kind === 'group') {
    const others = groups.filter((g) => g.id !== item.id);
    let index = 0;
    while (index < others.length && center > others[index].top + zoneH(others[index]) / 2) index++;
    return { groupId: item.id, index };
  }
  const from = groupOfRow(groups, item.id);
  if (!from) return { groupId: '', index: 0 };
  const allowed = groups.filter((g) => g.debt === from.debt);
  const distance = (g: DragGroup) =>
    center < g.top ? g.top - center : center > g.top + zoneH(g) ? center - (g.top + zoneH(g)) : 0;
  const target = allowed.reduce((best, g) => (distance(g) < distance(best) ? g : best), allowed[0]);
  let at = target.top + target.headH;
  let index = 0;
  for (const row of target.rows) {
    const middle = at + row.h / 2;
    at += row.h;
    if (row.id === item.id) continue;
    if (middle < center) index++;
  }
  return { groupId: target.id, index };
}

/** How far each element slides (px, down is positive) if `item` is dropped at `drop`: keys are `g:<id>` for a header and `c:<id>` for a row. The item itself is included, as where it settles. */
export function slides(groups: DragGroup[], item: DragItem, drop: Drop): Map<string, number> {
  const was = new Map<string, number>();
  const lay = (list: DragGroup[], into: Map<string, number>) => {
    let at = groups[0]?.top ?? 0;
    for (const g of list) {
      into.set(`g:${g.id}`, at);
      at += g.headH;
      for (const r of g.rows) {
        into.set(`c:${r.id}`, at);
        at += r.h;
      }
    }
  };
  lay(groups, was);
  const next = new Map<string, number>();
  lay(arranged(groups, item, drop), next);
  const slide = new Map<string, number>();
  for (const [key, top] of next) slide.set(key, top - (was.get(key) ?? top));
  return slide;
}

function arranged(groups: DragGroup[], item: DragItem, drop: Drop): DragGroup[] {
  if (item.kind === 'group') {
    const moving = groups.find((g) => g.id === item.id);
    if (!moving) return groups;
    const others = groups.filter((g) => g.id !== item.id);
    return [...others.slice(0, drop.index), moving, ...others.slice(drop.index)];
  }
  const from = groupOfRow(groups, item.id);
  const row = from?.rows.find((r) => r.id === item.id);
  if (!from || !row) return groups;
  return groups.map((g) => {
    const rows = g.rows.filter((r) => r.id !== item.id);
    if (g.id !== drop.groupId) return { ...g, rows };
    return { ...g, rows: [...rows.slice(0, drop.index), row, ...rows.slice(drop.index)] };
  });
}

/** The change that records a drop, or null when it leaves the item where it was. */
export function changeFor(groups: DragGroup[], item: DragItem, drop: Drop): Change | null {
  if (item.kind === 'group') {
    const was = groups.findIndex((g) => g.id === item.id);
    if (was < 0 || was === drop.index) return null;
    const others = groups.filter((g) => g.id !== item.id);
    return { moveGroup: item.id, before: others[drop.index]?.id ?? null };
  }
  const from = groupOfRow(groups, item.id);
  const target = groups.find((g) => g.id === drop.groupId);
  if (!from || !target) return null;
  if (from === target && from.rows.findIndex((r) => r.id === item.id) === drop.index) return null;
  const rows = target.rows.filter((r) => r.id !== item.id);
  return { moveCategory: item.id, masterId: target.id, before: rows[drop.index]?.id ?? null };
}

/** The change for moving an item one place up (-1) or down (1) within its own list, for the keyboard and VoiceOver; null at either end. */
export function stepChange(groups: DragGroup[], item: DragItem, dir: -1 | 1): Change | null {
  if (item.kind === 'group') {
    const at = groups.findIndex((g) => g.id === item.id);
    const to = at + dir;
    return at < 0 || to < 0 || to >= groups.length ? null : changeFor(groups, item, { groupId: item.id, index: to });
  }
  const from = groupOfRow(groups, item.id);
  if (!from) return null;
  const at = from.rows.findIndex((r) => r.id === item.id);
  const to = at + dir;
  return to < 0 || to >= from.rows.length ? null : changeFor(groups, item, { groupId: from.id, index: to });
}
