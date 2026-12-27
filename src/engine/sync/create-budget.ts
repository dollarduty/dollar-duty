// Desktop's File → Create New Budget, for a Dropbox budget. The phone is the budget's first device, A, and writes what desktop writes: a data
// folder "data1~<hex>" with devices/A.ydevice and <deviceGUID>/Budget.yfull, readme.txt, and Budget.ymeta last. There is
// no .ydiff: the first file holds everything. The entities are shaped as desktop's own, id for id and version for
// version (test/fixtures/golden/create); only the starting categories' names and readme.txt are Dollar Duty's. So the budget opens on desktop as one it made itself.
import { APP_NAME, CLIENT_ID } from './client';
import { DEVICE_FORMAT_VERSION, type DeviceFile } from './formats';
import { type BrowseIO, join } from './io';
import { type BudgetRules, createRules } from './rules-file';
import { CURRENT_DATA_VERSION, type Entity, serializeFull } from './model';

export type BudgetType = 'Personal' | 'Business';

/** Groups in the order they are listed, each with its categories. */
export type CategoryGroups = readonly (readonly [string, readonly string[]])[];

/**
 * The categories a new budget starts with, by budget type. They are Dollar Duty's own, not YNAB 4's list: to desktop
 * they are categories like any others.
 */
export const STARTING_CATEGORIES: Record<BudgetType, CategoryGroups> = {
  Personal: [
    ['Bills', ['Rent or Mortgage', 'Electricity & Gas', 'Water', 'Internet', 'Phone', 'Subscriptions']],
    ['Daily Life', ['Groceries', 'Eating Out', 'Transport', 'Home Supplies', 'Personal Care', 'Clothes', 'Fun']],
    ['Health & Insurance', ['Doctor & Pharmacy', 'Health Insurance', 'Car Insurance', 'Home Insurance']],
    ['Not Every Month', ['Car Upkeep', 'Home Upkeep', 'Gifts', 'Holidays & Celebrations']],
    ['Saving Up', ['Emergency Savings', 'Travel', 'Next Big Purchase']],
    ['Paying Off', ['Car Loan', 'Student Loan', 'Other Loans']],
    ['Giving', ['Donations']],
  ],
  Business: [
    ['Finding Customers', ['Advertising', 'Website', 'Sales Fees']],
    ['Running the Business', ['Workspace', 'Phone & Internet', 'Software', 'Supplies', 'Insurance', 'Bank Fees']],
    ['People', ['Wages', 'Freelancers', 'Bookkeeping & Legal']],
    ['Products', ['Stock & Materials', 'Shipping', 'Equipment']],
    ['On the Road', ['Vehicle & Fuel', 'Trips', 'Meals']],
    ['Tax', ['Income Tax', 'Sales Tax', 'Payroll Tax']],
  ],
};

/** The Personal categories for a country where the ones above mostly don't fit, by the budget's currency. */
export const LOCAL_CATEGORIES: Readonly<Record<string, CategoryGroups>> = {
  INR: [
    ['Bills', ['Rent', 'Mobile', 'Internet', 'Subscriptions', 'Electricity', 'Water & Maintenance', 'Cooking Gas']],
    [
      'Daily Life',
      [
        'Groceries',
        'Local Transport',
        'Fuel',
        'Eating Out',
        'House Help',
        'Medical',
        'Clothes',
        'Home Supplies',
        'Fun',
      ],
    ],
    [
      'Not Every Month',
      [
        'Vehicle Repairs',
        'Home Repairs',
        'Vehicle Insurance',
        'Life Insurance',
        'Health Insurance',
        'Birthdays',
        'Festivals',
      ],
    ],
    ['Saving Up', ['Emergency Savings', 'Next Vehicle', 'Travel']],
    [
      'Paying Off',
      ['Home Loan EMI', 'Vehicle Loan EMI', 'Education Loan EMI', 'Personal Loan EMI', 'Loan Interest & Fees'],
    ],
    ['Giving', ['Donations', 'Family Support']],
  ],
};

/** The readme.txt in a budget's folder, in our words. Desktop writes one of its own and never reads it. */
export const BUDGET_README = [
  'This folder is a budget. Dollar Duty (https://dollarduty.org) made it, and YNAB4 can open it too.',
  '',
  'Please leave the files in it as they are: the apps keep them in step with each other.',
  'To copy or move the budget, take the whole folder, never single files from it.',
  '',
].join('\r\n');

const INVALID = /[\\/:*?"<>|]/;

/** Why desktop would refuse `name` as a budget's name, or null when it is fine. */
export function budgetNameProblem(name: string): string | null {
  if (!name.trim()) return 'Give the budget a name';
  if (name.includes('~')) return 'The name cannot contain ~: budget folders use it to mark where the name ends';
  if (INVALID.test(name)) return 'The name cannot contain \\ / : * ? " < > or |, which folder names can’t hold';
  return null;
}

/** A budget's name with the characters a folder can't hold made "-", as cleanUpPlainBudgetName does. */
const cleanName = (name: string) => name.trim().replace(/[\\/:*?"<>|~]/g, '-');

/**
 * `name` if no budget in the folder has it (in any case), else "name (2)", "name (3)", ...,
 * counted from the name without a " (n)" of its own.
 */
export function uniqueBudgetName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  for (let n = 2; ; n++) if (!used.has(`${base} (${n})`.toLowerCase())) return `${base} (${n})`;
}

/** A sortableIndex at position `k` of a list desktop fills from the start: 0, then each one half way to the top. */
const sortableAt = (k: number) => (k === 0 ? 0 : 2 ** 31 - 1 - 2 ** (31 - k));

const monthAt = (month: string, offset: number) => {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + offset;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

export interface NewBudget {
  type: BudgetType;
  /** The locale money is written in ("hi_IN"); desktop's currencyLocale. */
  currencyLocale: string;
  /** The locale dates are written in ("en_GB"); desktop's dateLocale. */
  dateLocale: string;
  /** A Personal budget starts with the categories LOCAL_CATEGORIES has for this currency ("INR"). */
  localCategories?: string;
  /** Starts with exactly these instead: the create goldens give the ones desktop made, to compare everything else. */
  categories?: CategoryGroups;
}

/**
 * The entities of a new budget's first file, and the knowledge they make, as desktop's create makes them in `month`
 * ("yyyy-mm"): the budget's settings, the hidden master category, the starting categories, and the 27 months
 * internalEnsureDataIsConsistentWithCurrentDate makes (this month, 13 back, 13 ahead).
 */
export function newBudgetEntities(b: NewBudget, month: string): { entities: Map<string, Entity>; knowledge: string } {
  const entities = new Map<string, Entity>();
  const add = (e: Entity) => entities.set(e.entityId, e);
  add({
    entityId: 'A2',
    entityType: 'budgetMetaData',
    entityVersion: 'A-0',
    currencyISOSymbol: null,
    currencyLocale: b.currencyLocale,
    dateLocale: b.dateLocale,
    budgetType: b.type,
    strictBudget: 'TRUE',
  });
  add({
    subCategories: [],
    entityId: 'MasterCategory/__Hidden__',
    entityType: 'masterCategory',
    name: 'Hidden Categories',
    type: 'OUTFLOW',
    entityVersion: 'A-1',
    deleteable: false,
    sortableIndex: -1073741824,
    expanded: true,
  } as Entity);
  let id = 4;
  let version = 2;
  const starting =
    b.categories ??
    ((b.type === 'Personal' && b.localCategories && LOCAL_CATEGORIES[b.localCategories]) ||
      STARTING_CATEGORIES[b.type]);
  starting.forEach(([master, subs], m) => {
    const masterId = `A${id++}`;
    add({
      subCategories: [],
      entityId: masterId,
      entityType: 'masterCategory',
      name: master,
      type: 'OUTFLOW',
      entityVersion: `A-${version++}`,
      deleteable: true,
      sortableIndex: sortableAt(m + 3),
      expanded: true,
    } as Entity);
    subs.forEach((name, k) => {
      add({
        entityId: `A${id++}`,
        masterCategoryId: masterId,
        entityType: 'category',
        name,
        cachedBalance: null,
        type: 'OUTFLOW',
        entityVersion: `A-${version++}`,
        sortableIndex: sortableAt(k),
      });
    });
  });
  const offsets = [
    0,
    ...Array.from({ length: 13 }, (_, i) => -(i + 1)),
    ...Array.from({ length: 13 }, (_, i) => i + 1),
  ];
  for (const o of offsets) {
    const ym = monthAt(month, o);
    add({
      entityId: `MB/${ym}`,
      entityType: 'monthlyBudget',
      monthlySubCategoryBudgets: [],
      entityVersion: `A-${version++}`,
      month: `${ym}-01`,
    });
  }
  return { entities, knowledge: `A-${version - 1}` };
}

export interface Created {
  /** The new budget's folder: "<parent>/<name>~<HEX>.ynab4". */
  path: string;
  /** Its name, made unique among the budgets beside it. */
  name: string;
  dataFolder: string;
  knowledge: string;
}

/**
 * Creates a budget named `name` in `parent` as this device (`me`), in `month` ("yyyy-mm"). `hex` gives eight upper-case
 * hex digits, as desktop's folders have. Every file is created, never overwritten, and Budget.ymeta comes
 * last: a create cut off part-way leaves a folder no device opens as a budget, and nothing else touched.
 */
export async function createBudget(
  io: BrowseIO,
  parent: string,
  name: string,
  b: NewBudget,
  me: { deviceGUID: string; friendlyName: string },
  month: string,
  hex: () => string,
  rules: BudgetRules = 'ynab4',
): Promise<Created> {
  const { entities, knowledge } = newBudgetEntities(b, month);
  return writeNewBudget(io, parent, name, entities, knowledge, me, hex, rules);
}

/**
 * Writes a new budget folder holding `entities` at `knowledge`, all of this device's (A), as Create New Budget writes
 * one: the device file, the full file, readme.txt, and Budget.ymeta last. A budget on new YNAB's rules says so in Dollar
 * Duty's own file before Budget.ymeta, so none is ever opened on the wrong ones. Every file is created, never overwritten.
 */
export async function writeNewBudget(
  io: BrowseIO,
  parent: string,
  name: string,
  entities: ReadonlyMap<string, Entity>,
  knowledge: string,
  me: { deviceGUID: string; friendlyName: string },
  hex: () => string,
  rules: BudgetRules = 'ynab4',
): Promise<Created> {
  const problem = budgetNameProblem(name);
  if (problem) throw new Error(problem);
  const siblings = await io.entries(parent).catch(() => []);
  const taken = siblings
    .filter((e) => e.folder && /\.ynab4$/i.test(e.name))
    .map((e) => e.name.replace(/~[0-9A-F]{8}\.ynab4$/i, '').replace(/\.ynab4$/i, ''));
  const unique = uniqueBudgetName(cleanName(name), taken);
  const path = join(parent, `${unique}~${hex().toUpperCase()}.ynab4`);
  const dataFolder = `data1~${hex().toUpperCase()}`;
  const dataPath = join(path, dataFolder);
  const device: DeviceFile = {
    formatVersion: DEVICE_FORMAT_VERSION,
    deviceGUID: me.deviceGUID,
    shortDeviceId: 'A',
    YNABVersion: APP_NAME,
    deviceType: 'Web',
    clientId: CLIENT_ID,
    friendlyName: me.friendlyName,
    hasFullKnowledge: true,
    knowledge,
    knowledgeInFullBudgetFile: knowledge,
    lastDataVersionFullyKnown: CURRENT_DATA_VERSION,
    highestDataVersionImported: null,
  };
  await io.create(join(dataPath, 'devices', 'A.ydevice'), JSON.stringify(device, null, '\t'));
  await io.create(join(dataPath, me.deviceGUID, 'Budget.yfull'), serializeFull(entities, knowledge));
  await io.create(join(path, 'readme.txt'), BUDGET_README);
  if (rules !== 'ynab4') await createRules(io, path, rules);
  await io.create(
    join(path, 'Budget.ymeta'),
    JSON.stringify({ TED: 0, formatVersion: '2', relativeDataFolderName: dataFolder }, null, '\t'),
  );
  return { path, name: unique, dataFolder, knowledge };
}

/**
 * The budget at `path` renamed to `name`: its folder moved to the new name beside it, the "~HEX" suffix kept, and nothing
 * inside it changed (YNAB 4 names a budget by its folder alone). Refused, moving nothing, when the name is not one desktop
 * allows or another budget beside it has it (in any case). Resolves to the new path; the same path for the same name.
 */
export async function renameBudget(io: BrowseIO, path: string, name: string): Promise<string> {
  const problem = budgetNameProblem(name);
  if (problem) throw new Error(problem);
  const parent = path.slice(0, path.lastIndexOf('/'));
  const folder = path.slice(parent.length + 1);
  const suffix = /~[0-9A-F]{8}\.ynab4$/i.exec(folder)?.[0] ?? '.ynab4';
  const to = join(parent, `${name.trim()}${suffix}`);
  if (to === path) return path;
  const nameOf = (n: string) =>
    n
      .replace(/~[0-9A-F]{8}\.ynab4$/i, '')
      .replace(/\.ynab4$/i, '')
      .toLowerCase();
  const siblings = await io.entries(parent);
  if (!siblings.some((e) => e.folder && e.name === folder)) throw new Error('This budget is no longer in Dropbox.');
  if (
    siblings.some(
      (e) => e.folder && e.name !== folder && /\.ynab4$/i.test(e.name) && nameOf(e.name) === name.trim().toLowerCase(),
    )
  ) {
    throw new Error(`There is already a budget named “${name.trim()}”.`);
  }
  try {
    await io.moveFolder(path, to);
  } catch (e) {
    // A move whose answer was lost may still have happened: the folder at its new name, none at the old, is a move done.
    const now = await io.entries(parent).catch(() => null);
    const moved =
      now?.some((n) => n.folder && n.name === to.slice(parent.length + 1)) &&
      !now.some((n) => n.folder && n.name === folder);
    if (!moved) throw e;
  }
  return to;
}
