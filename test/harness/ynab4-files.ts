// The harness's own reading of a YNAB 4 budget folder: file names, version vectors, device files, Budget.yfull,
// and which fields desktop writes how. Dollar Duty has its own reading in src/engine/sync; the judges (validator.ts,
// compare.ts, the probes) do not borrow it, on purpose. A judge that shares the beliefs of the code it judges
// cannot catch the mistakes in them. The values below were taken from how desktop behaves and its files,
// once; when one of them changes, change it here and in src/engine/sync on its own evidence.

export type Entity = { entityId: string; entityType: string; [key: string]: unknown };
export type VV = Map<string, number>;

export const CURRENT_DATA_VERSION = '4.2';
const DEVICE_FORMAT_VERSION = '1.2';

/** The clientId Dollar Duty stamps into its own device files (src/engine/sync/client.ts). It never changes. */
export const DOLLAR_DUTY_CLIENT_ID = 'bb4afeb9-33c5-4050-8119-719b50ce7e3e';

/** Children nested in their parent in Budget.yfull but replicated on their own (isAggregateChildProperty). */
export const SEPARATE_CHILDREN: Record<string, { property: string; childType: string }[]> = {
  masterCategory: [{ property: 'subCategories', childType: 'category' }],
  monthlyBudget: [{ property: 'monthlySubCategoryBudgets', childType: 'monthlyCategoryBudget' }],
  payee: [
    { property: 'renameConditions', childType: 'payeeStringCondition' },
    { property: 'locations', childType: 'location' },
  ],
};

/** Root collections of Budget.yfull. */
const ROOT_LISTS = [
  'accountMappings',
  'payees',
  'transactions',
  'monthlyBudgets',
  'scheduledTransactions',
  'masterCategories',
  'accounts',
];

/** Fields Budget.yfull leaves out when false, null, 0 or "" (YNABVOToJSONBridge); diffs write them anyway. */
export const OMITTED_WHEN_FALSY = new Set([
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

/** Written into Budget.yfull by desktop's budget math without a new version: a cache, not replicated state. */
export const DERIVED_FIELDS = new Set(['cachedBalance']);

/** Children that ride inside their parent in diffs too (isPublishableWithoutParent = false). */
const NESTED_EMBEDDED = new Set(['subTransactions', 'matchedTransactions']);

export const join = (...p: string[]) => p.join('/').replace(/\/+/g, '/');

/** AS3 parseInt: leading whitespace, sign, then digits; anything after is ignored; nothing is 0. */
const int = (text: string) => {
  const m = /^\s*([+-]?\d+)/.exec(text);
  return m ? parseInt(m[1], 10) | 0 : 0;
};

/** "B-12" as desktop reads it (VersionVectorElement.parse): exactly one '-'. */
export function parseStamp(text: string): { device: string; counter: number } {
  const parts = text.split('-');
  if (parts.length !== 2) throw new Error(`Expected a single '-' in ${text}`);
  return { device: parts[0].trim(), counter: int(parts[1]) };
}

/** "A-12,B-3"; null for none. */
export function parseVV(text: string | null | undefined): VV | null {
  if (text == null || text === '') return null;
  const vv: VV = new Map();
  for (const part of text.split(',')) {
    const s = parseStamp(part);
    vv.set(s.device, Math.max(vv.get(s.device) ?? 0, s.counter));
  }
  return vv;
}

export const formatVV = (vv: VV) =>
  [...vv.keys()]
    .sort()
    .map((d) => `${d}-${vv.get(d)}`)
    .join(',');
export const get = (vv: VV, device: string) => vv.get(device) ?? 0;

/** A diff file name as desktop reads it: "<start>_<writer's end element>.ydiff"; the end is the start with that element raised. */
export function parseDiffName(name: string): { start: VV; end: VV; device: string } | null {
  if (!name.toLowerCase().endsWith('.ydiff')) return null;
  const parts = name.split('_');
  if (parts.length !== 2) return null;
  try {
    const start = parseVV(parts[0]);
    const own = parseStamp(parts[1]);
    if (!start) return null;
    const end = new Map(start);
    end.set(own.device, Math.max(get(start, own.device), own.counter));
    return { start, end, device: own.device };
  } catch {
    return null;
  }
}

/** A .ydevice file. */
export interface DeviceFile {
  formatVersion: string;
  deviceGUID: string;
  shortDeviceId: string;
  YNABVersion?: string | null;
  deviceType?: string | null;
  friendlyName?: string | null;
  hasFullKnowledge: boolean;
  knowledge: string | null;
  knowledgeInFullBudgetFile: string | null;
  [key: string]: unknown;
}

/** Reads a device file; throws where desktop does (SyncDeviceFile.createFromFile). */
export function parseDeviceFile(text: string): DeviceFile {
  const d = JSON.parse(text) as DeviceFile;
  if (!d.formatVersion) throw new Error('Could not read this device because it does not declare its format version');
  const [a, b] = [d.formatVersion, DEVICE_FORMAT_VERSION].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) {
      if ((a[i] ?? 0) > (b[i] ?? 0)) throw new Error(`Device format version too high: ${d.formatVersion}`);
      break;
    }
  }
  if (d.deviceGUID == null) throw new Error('deviceId cannot be null');
  if (d.shortDeviceId == null) throw new Error('shortDeviceId cannot be null');
  return d;
}

/** Budget.yfull (or the .ynab4 inside a .y4backup) as a flat entity map, its separately-replicated children pulled out. */
export function readFull(text: string): { knowledge: string | null; entities: Map<string, Entity> } {
  const root = JSON.parse(text) as Record<string, unknown>;
  const entities = new Map<string, Entity>();
  const put = (e: Entity) => {
    const own = { ...e };
    for (const c of SEPARATE_CHILDREN[e.entityType] ?? []) {
      const kids = own[c.property];
      delete own[c.property];
      if (Array.isArray(kids)) for (const k of kids as Entity[]) put(k);
    }
    entities.set(own.entityId, own);
  };
  for (const key of ROOT_LISTS) for (const e of (root[key] as Entity[] | null) ?? []) put(e);
  const bmd = root.budgetMetaData as Entity | undefined;
  if (bmd) entities.set(bmd.entityId, { ...bmd });
  const fmd = root.fileMetaData as Record<string, string> | undefined;
  return { knowledge: fmd?.currentKnowledge ?? (bmd?.currentKnowledge as string | undefined) ?? null, entities };
}

/** A budget folder's data folder and the device files desktop would read (one-letter names only). */
export async function readDevices(
  io: { list(p: string): Promise<string[]>; read(p: string): Promise<string> },
  budgetPath: string,
) {
  const meta = JSON.parse(await io.read(join(budgetPath, 'Budget.ymeta'))) as { relativeDataFolderName: string };
  const dataPath = join(budgetPath, meta.relativeDataFolderName);
  const devices: { file: string; device: DeviceFile }[] = [];
  for (const file of await io.list(join(dataPath, 'devices'))) {
    if (!file.toLowerCase().endsWith('.ydevice') || file.length !== 'A.ydevice'.length) continue;
    try {
      devices.push({ file, device: parseDeviceFile(await io.read(join(dataPath, 'devices', file))) });
    } catch {
      // A device desktop can't read; the validator judges device files where they are written.
    }
  }
  return { dataPath, devices };
}

/** An entity as two states are compared field by field: no derived fields, and no empty values of fields yfull omits. */
export function normalize(e: Entity, ignore: ReadonlySet<string> = DERIVED_FIELDS): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(e).sort()) {
    const v = e[k];
    if (ignore.has(k) || v === undefined || v === null) continue;
    if (OMITTED_WHEN_FALSY.has(k) && !v) continue;
    out[k] = Array.isArray(v) && NESTED_EMBEDDED.has(k) ? (v as Entity[]).map((c) => normalize(c, ignore)) : v;
  }
  return out;
}
