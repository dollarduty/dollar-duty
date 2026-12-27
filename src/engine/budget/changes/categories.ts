// Managing categories and master categories as desktop's budget screen does: add, rename, hide and show, delete
// and reorder. Each change becomes the facts it changes (src/engine/budget/changes/fields.ts); src/engine/budget/changes/record.ts
// records them. Where desktop would renumber a group's categories or
// invent a name, the change is left to desktop; the groups themselves are renumbered as desktop does (placeMaster).
import type { Entity } from '../../sync';
import type { CategoryDone, Ctx, Fact } from '../model';
import { FIELDS } from './fields';
import { masterList, placeMaster, subCategoriesOf, text } from './records';
import { roundAmount } from '../../core/currency';
import { isMonth, noted, together, unchanged, type Work } from './changing';
import {
  categoryBudgetId,
  HIDDEN_MASTER,
  hiddenCategoryName,
  isBuiltInMaster,
  hiddenCategoryParts,
  PRE_YNAB_DEBT_MASTER,
  PRE_YNAB_DEBT_MASTER_NAME,
  sortableIndexBetween,
} from '../../core/schema';

/** With a category or group hidden: how much of each category's budgeted goes back to Available to Budget in `month`. */
export interface Release {
  month: string;
  amounts: Record<string, number>;
}

export type CategoryChange =
  /** A category at the end of a master category, as desktop adds one and the person names it. */
  | { addCategory: { name: string; masterId: string } }
  /** A master category before the budget's first, as desktop adds one. */
  | { addGroup: { name: string } }
  /** A category renamed, hidden, or shown again. A hidden category can't be renamed, as on desktop. */
  | { editCategory: string; set: { name?: string; hidden?: boolean }; release?: Release }
  /** A master category renamed, or hidden with all its categories. */
  | { editGroup: string; set: { name?: string; hidden?: true }; release?: Release }
  | { deleteCategory: string }
  | { deleteGroup: string }
  /** A category moved to just before `before` in `masterId`, or to its end. */
  | { moveCategory: string; masterId: string; before: string | null }
  | { moveGroup: string; before: string | null }
  /**
   * A category's or a master category's own note, the one desktop's category list shows by the name, apart from
   * each month's. '' removes it, as desktop's Delete does.
   */
  | { categoryNote: string; note: string };

const KINDS = [
  'addCategory',
  'addGroup',
  'editCategory',
  'editGroup',
  'deleteCategory',
  'deleteGroup',
  'moveCategory',
  'moveGroup',
  'categoryNote',
] as const;

/**
 * What a change makes: its facts, how history words it and what it did; or only what it says when nothing changes.
 * A label of '' keeps the change out of the history: moving and renaming categories and master categories is arranging the list, not a decision to take back.
 */
type CategoryOutcome = { facts: Fact[]; label: string; done: CategoryDone } | { done: CategoryDone | null };

/** Master category names desktop reserves, lower case. */
const RESERVED = new Set([
  'income',
  '__internal__',
  '__supplementalincome__',
  '__primaryincome__',
  '__split__',
  '__hidden__',
  'hidden categories',
  'add new category...',
  PRE_YNAB_DEBT_MASTER_NAME.toLowerCase(),
]);

/** Why desktop won't take `name` for a category, or a master category when `master`; null when it will. */
export function categoryNameProblem(name: string, master: boolean): string | null {
  const n = name.trim();
  if (!n) return 'The category must have a name';
  if (n.includes(':') || n.includes('`')) return 'A category name can’t contain “:” or “`”';
  if (master && RESERVED.has(n.toLowerCase())) return 'That name is reserved';
  return null;
}

const indexOf = (e: Entity) => Number(e.sortableIndex ?? 0);

function categoryFacts(c: Ctx, change: CategoryChange, ids: { entityId(): string }): CategoryOutcome {
  // Desktop's own Income and internal master categories aren't the budget's to edit, even when held as entities.
  const live = (id: string, type: string) => {
    const e = c.live(id);
    return e?.entityType === type && !(type === 'masterCategory' && isBuiltInMaster(id)) ? e : undefined;
  };
  const masters = () =>
    [...c.replica.entities.values()].filter((e) => e.entityType === 'masterCategory' && !e.isTombstone);
  // Desktop finds a category by name within its master category, and a master by name among them all.
  const subTaken = (masterId: string, n: string, except?: string) =>
    subCategoriesOf(c, masterId).some(
      (e) => e.entityId !== except && text(e.name).toLowerCase() === n.trim().toLowerCase(),
    );
  const masterTaken = (n: string, except?: string) =>
    masters().some((e) => e.entityId !== except && text(e.name).toLowerCase() === n.trim().toLowerCase());
  const nothing = (done: CategoryDone | null = null): CategoryOutcome => ({ done });
  const atEndOf = (masterId: string, except?: string) => {
    const subs = subCategoriesOf(c, masterId).filter((e) => e.entityId !== except);
    return sortableIndexBetween(subs.length ? indexOf(subs[subs.length - 1]) : null, null);
  };
  const place = (e: Entity) => ({ masterId: String(e.masterCategoryId), index: indexOf(e), name: text(e.name) });
  // The account's own names: Pre-YNAB Debt and its categories follow the accounts, so they aren't edited here.
  const isDebt = (masterId: string) => masterId === PRE_YNAB_DEBT_MASTER;

  /** Hides a category, as desktop does: renamed for where it was, at the end of Hidden. */
  const hide = (e: Entity, master: Entity): Fact | null => {
    const index = atEndOf(HIDDEN_MASTER);
    if (index === null) return null;
    return {
      key: e.entityId,
      field: 'categoryPlace',
      before: place(e),
      after: {
        masterId: HIDDEN_MASTER,
        index,
        name: hiddenCategoryName(text(master.name), text(e.name), master.entityId),
      },
    };
  };

  if ('addCategory' in change) {
    const { name, masterId } = change.addCategory;
    if (!live(masterId, 'masterCategory') || masterId === HIDDEN_MASTER || isDebt(masterId)) return nothing();
    if (categoryNameProblem(name, false)) return nothing('category-name-invalid');
    if (subTaken(masterId, name)) return nothing('category-name-taken');
    return {
      facts: [{ key: ids.entityId(), field: 'category', before: null, after: { name: name.trim(), masterId } }],
      label: `Added category ${name.trim()}`,
      done: 'category-added',
    };
  }

  if ('addGroup' in change) {
    const { name } = change.addGroup;
    if (categoryNameProblem(name, true)) return nothing('category-name-invalid');
    if (masterTaken(name)) return nothing('category-name-taken');
    return {
      facts: [{ key: ids.entityId(), field: 'master', before: null, after: { name: name.trim() } }],
      label: `Added group ${name.trim()}`,
      done: 'group-added',
    };
  }

  if ('editCategory' in change) {
    const e = live(change.editCategory, 'category');
    if (!e) return nothing();
    const masterId = String(e.masterCategoryId);
    const hidden = masterId === HIDDEN_MASTER;
    const { name, hidden: hide_ } = change.set;
    if (hide_ === true && !hidden) {
      const master = live(masterId, 'masterCategory');
      if (!master) return nothing();
      const fact = hide(e, master);
      if (!fact) return nothing('reorder-on-desktop');
      return { facts: [fact], label: `Hid category ${text(e.name)}`, done: 'category-hidden' };
    }
    if (hide_ === false && hidden) {
      // Back to its old master category, by id, else by name, at the end.
      const parts = hiddenCategoryParts(text(e.name));
      if (!parts) return nothing('category-on-desktop');
      const old = parts.masterName === PRE_YNAB_DEBT_MASTER_NAME ? PRE_YNAB_DEBT_MASTER : parts.masterId;
      const target =
        (old ? c.replica.entities.get(old) : undefined) ?? masters().find((m) => text(m.name) === parts.masterName);
      // A master category desktop would make anew, or a name it would number to tell apart: left to desktop.
      if (target?.entityType !== 'masterCategory') return nothing('category-on-desktop');
      if (subTaken(target.entityId, parts.name)) return nothing('category-name-taken');
      const facts: Fact[] = [];
      if (target.isTombstone) {
        if (masterTaken(text(target.name))) return nothing('category-on-desktop');
        facts.push({ key: target.entityId, field: 'masterLive', before: false, after: true });
      }
      // A master category shown again has no categories yet: the first goes at 0.
      const index = target.isTombstone ? 0 : atEndOf(target.entityId);
      if (index === null) return nothing('reorder-on-desktop');
      facts.push({
        key: e.entityId,
        field: 'categoryPlace',
        before: place(e),
        after: { masterId: target.entityId, index, name: parts.name },
      });
      return { facts, label: `Showed category ${parts.name}`, done: 'category-shown' };
    }
    if (name === undefined || hidden || isDebt(masterId) || text(e.name) === name.trim()) return nothing();
    if (categoryNameProblem(name, false)) return nothing('category-name-invalid');
    if (subTaken(masterId, name, e.entityId)) return nothing('category-name-taken');
    return {
      facts: [{ key: e.entityId, field: 'categoryName', before: text(e.name), after: name.trim() }],
      label: '',
      done: 'category-saved',
    };
  }

  if ('editGroup' in change) {
    const m = live(change.editGroup, 'masterCategory');
    if (!m || m.entityId === HIDDEN_MASTER) return nothing();
    if (change.set.hidden) {
      // Hiding a master category: each of its categories, in order, then the master itself.
      const facts: Fact[] = [];
      let last: number | null = (() => {
        const hiddenSubs = subCategoriesOf(c, HIDDEN_MASTER);
        return hiddenSubs.length ? indexOf(hiddenSubs[hiddenSubs.length - 1]) : null;
      })();
      for (const s of subCategoriesOf(c, m.entityId)) {
        const index = sortableIndexBetween(last, null);
        if (index === null) return nothing('reorder-on-desktop');
        facts.push({
          key: s.entityId,
          field: 'categoryPlace',
          before: place(s),
          after: { masterId: HIDDEN_MASTER, index, name: hiddenCategoryName(text(m.name), text(s.name), m.entityId) },
        });
        last = index;
      }
      facts.push({ key: m.entityId, field: 'masterLive', before: true, after: false });
      return { facts, label: `Hid group ${text(m.name)}`, done: 'group-hidden' };
    }
    const name = change.set.name;
    if (name === undefined || isDebt(m.entityId) || text(m.name) === name.trim()) return nothing();
    if (categoryNameProblem(name, true)) return nothing('category-name-invalid');
    if (masterTaken(name, m.entityId)) return nothing('category-name-taken');
    return {
      facts: [{ key: m.entityId, field: 'masterName', before: text(m.name), after: name.trim() }],
      label: '',
      done: 'group-saved',
    };
  }

  if ('categoryNote' in change) {
    const e = live(change.categoryNote, 'category') ?? live(change.categoryNote, 'masterCategory');
    // Hidden Categories is desktop's own list, with no note of its own.
    if (!e || e.entityId === HIDDEN_MASTER) return nothing();
    const before = text(e.note).trim();
    const after = change.note.trim();
    if (before === after) return nothing();
    const shown =
      String(e.masterCategoryId) === HIDDEN_MASTER
        ? (hiddenCategoryParts(text(e.name))?.name ?? text(e.name))
        : text(e.name);
    return {
      facts: [{ key: e.entityId, field: 'categoryNote', before, after }],
      label: `${after ? 'Note on' : 'Removed note on'} ${shown}`,
      done: after ? 'note-saved' : 'note-removed',
    };
  }

  if ('deleteCategory' in change) {
    const e = live(change.deleteCategory, 'category');
    if (!e) return nothing();
    // The debt categories belong to their accounts.
    if (isDebt(String(e.masterCategoryId))) return nothing('category-on-desktop');
    const shown =
      String(e.masterCategoryId) === HIDDEN_MASTER
        ? (hiddenCategoryParts(text(e.name))?.name ?? text(e.name))
        : text(e.name);
    return {
      facts: [{ key: e.entityId, field: 'categoryDeleted', before: false, after: true }],
      label: `Deleted category ${shown}`,
      done: 'category-deleted',
    };
  }

  if ('deleteGroup' in change) {
    const m = live(change.deleteGroup, 'masterCategory');
    if (!m || m.entityId === HIDDEN_MASTER || isDebt(m.entityId)) return nothing();
    return {
      facts: [{ key: m.entityId, field: 'masterDeleted', before: false, after: true }],
      label: `Deleted group ${text(m.name)}`,
      done: 'group-deleted',
    };
  }

  if ('moveCategory' in change) {
    const e = live(change.moveCategory, 'category');
    const { masterId, before } = change;
    const from = e && String(e.masterCategoryId);
    if (!e || !from || !live(masterId, 'masterCategory') || before === e.entityId) return nothing();
    // Moving into or out of Hidden is hiding or showing; the debt categories stay with Pre-YNAB Debt.
    if ([from, masterId].includes(HIDDEN_MASTER) || isDebt(from) !== isDebt(masterId)) return nothing();
    if (masterId !== from && subTaken(masterId, text(e.name))) return nothing('category-name-taken');
    const others = subCategoriesOf(c, masterId).filter((s) => s.entityId !== e.entityId);
    const at = before === null ? others.length : others.findIndex((s) => s.entityId === before);
    if (at < 0) return nothing();
    const [prev, next] = [others[at - 1], others[at]];
    const now = indexOf(e);
    if (masterId === from && (!prev || indexOf(prev) < now) && (!next || now < indexOf(next))) return nothing();
    const index = sortableIndexBetween(prev ? indexOf(prev) : null, next ? indexOf(next) : null);
    if (index === null) return nothing('reorder-on-desktop');
    return {
      facts: [
        { key: e.entityId, field: 'categoryPlace', before: place(e), after: { masterId, index, name: text(e.name) } },
      ],
      label: '',
      done: 'category-moved',
    };
  }

  const m = live(change.moveGroup, 'masterCategory');
  if (!m || m.entityId === HIDDEN_MASTER || change.before === m.entityId) return nothing();
  const list = masterList(c).filter((x) => x.id !== m.entityId);
  // Before the budget's first master category is after the built-in ones, as desktop's list has them.
  const at = change.before === null ? list.length : list.findIndex((x) => x.id === change.before);
  if (at < 0) return nothing();
  const [prev, next] = [list[at - 1], list[at]];
  const now = indexOf(m);
  if ((!prev || prev.index < now) && (!next || now < next.index)) return nothing();
  const placed = placeMaster(list, at);
  if (!placed) return nothing('reorder-on-desktop');
  const facts: Fact[] = placed.moved.map((x) => ({ key: x.id, field: 'masterIndex', before: x.from, after: x.to }));
  return {
    facts: [...facts, { key: m.entityId, field: 'masterIndex', before: now, after: placed.index }],
    label: '',
    done: 'group-moved',
  };
}

/** The money that leaves the categories `hiding` hides, as moves: each written relative to what its cell holds by then. */
function released({ c, currency }: Work, { month, amounts }: Release, hiding: Fact[]): Fact[] {
  if (!isMonth(month)) return [];
  const going = new Set(hiding.filter((f) => f.field === 'categoryPlace').map((f) => f.key));
  return Object.entries(amounts).flatMap(([id, wanted]) => {
    const amount = Number.isFinite(wanted) ? roundAmount(wanted, currency.digits) : 0;
    if (!going.has(id) || amount <= 0) return [];
    const key = categoryBudgetId(month, id);
    // biome-ignore lint/style/noNonNullAssertion: a budgeted amount always reads (0 when the cell is missing)
    const before = FIELDS.budgeted.read(c, key)! as number;
    return [
      {
        key,
        field: 'budgeted' as const,
        before,
        after: roundAmount(before - amount, currency.digits),
        relative: true as const,
      },
    ];
  });
}

export const categoryChanges = together(KINDS, (work, change: CategoryChange) => {
  const out = categoryFacts(work.c, change, work.ids);
  if (!('facts' in out)) return unchanged(out.done);
  const freed = 'release' in change && change.release ? released(work, change.release, out.facts) : [];
  return noted(
    freed.length ? `${out.label}, its money moved to be budgeted` : out.label,
    [...out.facts, ...freed],
    out.done,
  );
});
