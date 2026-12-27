// The replicated data model as it appears on disk: untyped JSON entities keyed by entityId.
//
// Entities stay as the JSON objects found in the files, so fields this code
// does not know about survive a round trip.

import { parseStamp, type Stamp } from './vv';

export type Entity = { entityId: string; entityType: string; [key: string]: unknown };

/**
 * Children that are nested in their parent inside Budget.yfull but are replicated as entities of
 * their own (each has its own entityVersion and is published as a separate diff item).
 */
export const SEPARATE_CHILDREN: Record<string, { property: string; childType: string; parentKey: string }[]> = {
  masterCategory: [{ property: 'subCategories', childType: 'category', parentKey: 'masterCategoryId' }],
  monthlyBudget: [
    { property: 'monthlySubCategoryBudgets', childType: 'monthlyCategoryBudget', parentKey: 'parentMonthlyBudgetId' },
  ],
  payee: [
    { property: 'renameConditions', childType: 'payeeStringCondition', parentKey: 'parentPayeeId' },
    { property: 'locations', childType: 'location', parentKey: 'parentPayeeId' },
  ],
};

/** Root collections of Budget.yfull, in the order desktop writes them. */
export const ROOT_LISTS: Record<string, string> = {
  accountMappings: 'accountMapping',
  payees: 'payee',
  transactions: 'transaction',
  monthlyBudgets: 'monthlyBudget',
  scheduledTransactions: 'scheduledTransaction',
  masterCategories: 'masterCategory',
  accounts: 'account',
};

export function stampOf(e: Entity): Stamp {
  const v = e.entityVersion;
  if (typeof v !== 'string' || !v) throw new Error(`Entity ${e.entityId} has no entityVersion`);
  return parseStamp(v);
}

export function isTombstone(e: Entity | undefined): boolean {
  return !!e?.isTombstone;
}

export interface Snapshot {
  /** fileMetaData.currentKnowledge */
  knowledge: string | null;
  dataVersion: string | null;
  budgetMetaData: Entity | null;
  entities: Map<string, Entity>;
  /** Root-level keys this code does not model, kept verbatim. */
  extraRoot: Record<string, unknown>;
  /** Each parent whose list of separate children held none (`childlessKey`): true when the file had [], false when null. */
  childless: Map<string, boolean>;
}

/**
 * Names a parent's list of separate children. Desktop writes a list with nothing in it as null until the parent has
 * had a child, and as [] from then on (a payee combined into another keeps `"renameConditions": []`), which the
 * entities alone don't say: a full file is written back as it was read only with this kept beside them.
 */
export const childlessKey = (parentId: string, property: string) => `${parentId}/${property}`;

/** Parses Budget.yfull (or the .ynab4 file inside a .y4backup) into a flat entity map. */
export function parseFull(text: string): Snapshot {
  const root = JSON.parse(text) as Record<string, unknown>;
  const entities = new Map<string, Entity>();
  const extraRoot: Record<string, unknown> = {};
  const childless = new Map<string, boolean>();
  const put = (e: Entity) => {
    const own = { ...e };
    for (const c of SEPARATE_CHILDREN[e.entityType] ?? []) {
      const kids = own[c.property];
      if (c.property in own && !(Array.isArray(kids) && kids.length))
        childless.set(childlessKey(e.entityId, c.property), Array.isArray(kids));
      delete own[c.property];
      if (Array.isArray(kids)) for (const k of kids as Entity[]) put(k);
    }
    entities.set(own.entityId, own);
  };
  for (const [key, value] of Object.entries(root)) {
    if (key in ROOT_LISTS) for (const e of (value as Entity[] | null) ?? []) put(e);
    else if (key !== 'fileMetaData' && key !== 'budgetMetaData') extraRoot[key] = value;
  }
  const fmd = (root.fileMetaData ?? null) as Record<string, string> | null;
  const bmd = (root.budgetMetaData ?? null) as Entity | null;
  if (bmd) entities.set(bmd.entityId, { ...bmd });
  return {
    knowledge: fmd?.currentKnowledge ?? (bmd?.currentKnowledge as string | undefined) ?? null,
    dataVersion: fmd?.budgetDataVersion ?? (bmd?.budgetDataVersion as string | undefined) ?? null,
    budgetMetaData: bmd,
    entities,
    extraRoot,
    childless,
  };
}

/** system.Version comparison ("4.2" vs "4.2.0" vs "4.10"). */
export function compareDataVersions(a: string | null, b: string | null): number {
  if (a == null || b == null) return a == null ? (b == null ? 0 : -1) : 1;
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const CURRENT_DATA_VERSION = '4.2';

/** Budget.yfull's root keys in the order desktop writes them (as found in its files). */
const FULL_ORDER = [
  'payees',
  'transactions',
  'accounts',
  'budgetMetaData',
  'monthlyBudgets',
  'fileMetaData',
  'masterCategories',
  'scheduledTransactions',
  'accountMappings',
];

/**
 * The fields desktop leaves out of a full file when they are false, null, 0 or "" (at any depth). A diff keeps them, so an entity taken in from a diff has them.
 */
export const NOT_WRITTEN_IF_FALSY = new Set([
  'isTombstone',
  'FID',
  'FITID',
  'YNABID',
  'source',
  'checkNumber',
  'cleared',
  'dateEnteredFromSchedule',
  'targetAccountId',
  'transferTransactionId',
  'importedPayee',
  'flag',
  'payeeId',
  'memo',
  'subTransactions',
  'matchedTransactions',
  'parentTransactionIdIfMatched',
  'bankAccountId',
  'note',
  'priorBalance',
  'madeWithKnowledge',
  'isResolvedConflict',
]);
const desktopReplacer = (key: string, value: unknown) => (NOT_WRITTEN_IF_FALSY.has(key) && !value ? undefined : value);

/**
 * Budget.yfull for `entities` (tombstones included, as desktop keeps them) at `knowledge`: each root list with its
 * separate children nested back in their parents, as parseFull found them, and the root keys it did not model; written
 * as desktop writes it, without the fields it leaves out. `childless` (Snapshot.childless, Replica.childless) says which
 * lists with nothing in them are [] and which null; without it, a payee's and a deleted parent's are null and the rest [].
 */
export function serializeFull(
  entities: ReadonlyMap<string, Entity>,
  knowledge: string,
  extraRoot: Record<string, unknown> = {},
  childless?: ReadonlyMap<string, boolean>,
): string {
  const typeToRoot = new Map(Object.entries(ROOT_LISTS).map(([root, type]) => [type, root]));
  const childOf = new Map<string, { property: string; parentKey: string }>();
  for (const kids of Object.values(SEPARATE_CHILDREN)) for (const k of kids) childOf.set(k.childType, k);
  const children = new Map<string, Map<string, Entity[]>>();
  const lists = new Map<string, Entity[]>(Object.keys(ROOT_LISTS).map((r) => [r, []]));
  let budgetMetaData: Entity | null = null;
  for (const e of entities.values()) {
    if (e.entityType === 'budgetMetaData') budgetMetaData = e;
    const child = childOf.get(e.entityType);
    if (child) {
      const parent = String(e[child.parentKey]);
      const byProperty = children.get(parent) ?? new Map<string, Entity[]>();
      byProperty.set(child.property, [...(byProperty.get(child.property) ?? []), e]);
      children.set(parent, byProperty);
    } else lists.get(typeToRoot.get(e.entityType) ?? '')?.push(e);
  }
  const nest = (e: Entity): Entity => {
    const kids = SEPARATE_CHILDREN[e.entityType];
    if (!kids) return e;
    const out: Entity = { ...e };
    for (const k of kids) {
      const found = children.get(e.entityId)?.get(k.property);
      // With nothing in it: as the file it came from had it; else null for a payee's and a deleted parent's, as desktop writes them, and [] for the rest.
      const list = childless?.get(childlessKey(e.entityId, k.property)) ?? !(e.entityType === 'payee' || e.isTombstone);
      out[k.property] = found ? found.map(nest) : list ? [] : null;
    }
    return out;
  };
  const root: Record<string, unknown> = {};
  for (const key of FULL_ORDER) {
    if (key === 'budgetMetaData') root[key] = budgetMetaData;
    else if (key === 'fileMetaData')
      root[key] = { entityType: 'fileMetaData', budgetDataVersion: CURRENT_DATA_VERSION, currentKnowledge: knowledge };
    else root[key] = (lists.get(key) ?? []).map(nest);
  }
  return JSON.stringify({ ...root, ...extraRoot }, desktopReplacer, '\t');
}
