// The goldens of desktop's File → Create New Budget (test/fixtures/golden/create): the folder YNAB 4 desktop made, and
// the comparer that holds Dollar Duty's own create to it. Shared by the replay (test/golden-create.test.ts, any machine) and
// the maker, which runs YNAB 4 (CONTRIBUTING.md). Nothing here starts AIR.
//
// A case is case.json (what was asked for, the month desktop made it in, and which desktop made it) and after/, desktop's
// budget folder as it wrote it, less its first backup (Backup_*.y4backup) and budgetSettings.ybsettings, which hold this
// machine's paths and are never synced. What is compared is what a device reads: Budget.ymeta, the device
// file's knowledge and the full file's entities. Dollar Duty's starting categories and readme.txt are its own, so its create
// is given desktop's categories to compare, and readme.txt only has to be there (desktop never reads it). The random parts (the folder's and data folder's hex, the device GUID,
// its name and kind) are each checked for their form instead.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { type CategoryGroups, createBudget, MemoryIO, type NewBudget } from '../../src/engine/sync';
import { parseFull } from '../../src/engine/sync/model';
import { GOLDEN, type MadeBy } from './golden-cases';

export const CREATE_GOLDEN = join(GOLDEN, 'create');

export interface CreateCase {
  name: string;
  dir: string;
  create: NewBudget & { name: string };
  /** The month desktop made it in, "yyyy-mm": its months are counted from it. */
  month: string;
  madeBy: MadeBy;
}

/** What the maker asks desktop to create. */
export const CREATE_CASES: Omit<CreateCase, 'dir' | 'month' | 'madeBy'>[] = [
  {
    name: 'create-personal',
    create: { name: 'My Budget', type: 'Personal', currencyLocale: 'hi_IN', dateLocale: 'en_GB' },
  },
  {
    name: 'create-business',
    create: { name: 'Shop & Co (2)', type: 'Business', currencyLocale: 'en_US', dateLocale: 'de_DE' },
  },
];

export function createCases(): CreateCase[] {
  if (!existsSync(CREATE_GOLDEN)) return [];
  return readdirSync(CREATE_GOLDEN)
    .map((n) => join(CREATE_GOLDEN, n))
    .filter((d) => statSync(d).isDirectory() && existsSync(join(d, 'case.json')))
    .sort()
    .map((dir) => ({ ...(JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')) as Omit<CreateCase, 'dir'>), dir }));
}

/** Files desktop writes for itself alone: its first backup and its per-machine settings. */
export const isDesktopOnly = (path: string) =>
  /(^|\/)Backup_[^/]*\.y4backup$/.test(path) || path.endsWith('.ybsettings');

/** The files under a budget folder on disk, by path inside it, less desktop's own. */
export function filesOnDisk(budget: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (!isDesktopOnly(relative(budget, p))) out.set(relative(budget, p), readFileSync(p, 'utf8'));
    }
  };
  walk(budget);
  return out;
}

/** The one budget folder in a case's after/ (its name holds desktop's hex). */
export function goldenBudget(c: CreateCase): { folderName: string; files: Map<string, string> } {
  const after = join(c.dir, 'after');
  const [folderName] = readdirSync(after).filter((n) => n.endsWith('.ynab4'));
  if (!folderName) throw new Error(`${c.name} has no budget folder in after/`);
  return { folderName, files: filesOnDisk(join(after, folderName)) };
}

/** The groups and categories a budget desktop created starts with, in its order. */
export function categoriesOf(b: { files: Map<string, string> }): CategoryGroups {
  const full = [...b.files].find(([p]) => p.endsWith('/Budget.yfull'))?.[1];
  if (!full) throw new Error('no Budget.yfull');
  const all = [...parseFull(full).entities.values()];
  const byPlace = (x: (typeof all)[number], y: (typeof all)[number]) =>
    Number(x.sortableIndex) - Number(y.sortableIndex);
  return all
    .filter((e) => e.entityType === 'masterCategory' && e.entityId !== 'MasterCategory/__Hidden__')
    .sort(byPlace)
    .map((m) => [
      String(m.name),
      all
        .filter((e) => e.entityType === 'category' && e.masterCategoryId === m.entityId)
        .sort(byPlace)
        .map((e) => String(e.name)),
    ]);
}

/**
 * Dollar Duty's create of the same budget in the same month, into an empty YNAB folder. With `like`, it starts with that
 * budget's categories, so the two can be compared entity for entity; without, with Dollar Duty's own.
 */
export async function phoneCreate(
  c: Pick<CreateCase, 'create' | 'month'>,
  like?: { files: Map<string, string> },
): Promise<{ folderName: string; files: Map<string, string> }> {
  const io = new MemoryIO();
  let n = 0;
  const hex = () => (0x1a2b3c4d + n++).toString(16).toUpperCase();
  const { name, ...rest } = c.create;
  const b = like ? { ...rest, categories: categoriesOf(like) } : rest;
  const made = await createBudget(
    io,
    '/YNAB',
    name,
    b,
    { deviceGUID: '00000000-0000-4000-8000-000000000001', friendlyName: 'Golden phone' },
    c.month,
    hex,
  );
  const prefix = `${made.path}/`;
  return {
    folderName: made.path.slice('/YNAB/'.length),
    files: new Map(
      [...io.files].filter(([p]) => p.startsWith(prefix)).map(([p, text]) => [p.slice(prefix.length), text]),
    ),
  };
}

const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
        )
      : v;

const DEVICE_FIELDS = [
  'formatVersion',
  'shortDeviceId',
  'hasFullKnowledge',
  'knowledge',
  'knowledgeInFullBudgetFile',
  'lastDataVersionFullyKnown',
  'highestDataVersionImported',
];

/**
 * What a device reads of a created budget, with the random parts replaced by their form: the folder's layout, Budget.ymeta,
 * the device file's sync fields and the full file's entities (key order aside: desktop's JSON writer orders
 * keys by hash). Throws when a part is missing or has the wrong form.
 */
export function readable(b: { folderName: string; files: Map<string, string> }): Record<string, unknown> {
  const m = /^(.*)~[0-9A-F]{8}\.ynab4$/.exec(b.folderName);
  if (!m) throw new Error(`${b.folderName} is not "<name>~<8 hex>.ynab4"`);
  const meta = JSON.parse(b.files.get('Budget.ymeta') ?? 'null') as Record<string, unknown> | null;
  if (!meta) throw new Error('no Budget.ymeta');
  const data = String(meta.relativeDataFolderName);
  if (!/^data1~[0-9A-F]{8}$/.test(data)) throw new Error(`relativeDataFolderName ${data} is not "data1~<8 hex>"`);
  const device = JSON.parse(b.files.get(`${data}/devices/A.ydevice`) ?? 'null') as Record<string, unknown> | null;
  if (!device) throw new Error('no devices/A.ydevice');
  const guid = String(device.deviceGUID);
  if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(guid))
    throw new Error(`deviceGUID ${guid} is not a GUID`);
  const full = b.files.get(`${data}/${guid}/Budget.yfull`);
  if (!full) throw new Error(`no ${data}/${guid}/Budget.yfull`);
  return {
    name: m[1],
    layout: [...b.files.keys()].map((p) => p.replace(data, 'DATA').replace(guid, 'GUID')).sort(),
    meta: { ...meta, relativeDataFolderName: 'DATA' },
    device: Object.fromEntries(DEVICE_FIELDS.map((k) => [k, device[k]])),
    full: sortKeys(JSON.parse(full)),
  };
}

/** Where `phone` differs from `desktop`, as lines; none when a device reads the two the same. */
export function compareCreated(
  desktop: { folderName: string; files: Map<string, string> },
  phone: { folderName: string; files: Map<string, string> },
): string[] {
  let d: Record<string, unknown>;
  let p: Record<string, unknown>;
  try {
    d = readable(desktop);
  } catch (e) {
    return [`desktop's folder: ${(e as Error).message}`];
  }
  try {
    p = readable(phone);
  } catch (e) {
    return [`Dollar Duty's folder: ${(e as Error).message}`];
  }
  return Object.keys(d)
    .filter((k) => JSON.stringify(d[k]) !== JSON.stringify(p[k]))
    .map(
      (k) => `${k}: desktop ${JSON.stringify(d[k]).slice(0, 300)} / Dollar Duty ${JSON.stringify(p[k]).slice(0, 300)}`,
    );
}
