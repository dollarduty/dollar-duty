// Protocol validator (target T1): what Dollar Duty writes must be something YNAB 4 desktop itself writes.
//
// Two parts, both pure (no file system), so tests, the desktop judge and a CLI can share them:
//
// (a) Write allowlist. `ValidatingIO` wraps a `SyncIO` and refuses any write that is not this
//     device's own `devices/<letter>.ydevice` or a create-only `<own GUID>/<name>.ydiff`. It never
//     passes anything on to the store that it has refused, so a test fails at the offending call.
//     `SyncIO` has no delete; `assertOnlyOwnFilesChanged` covers deletes and edits made by any other
//     route by comparing a folder before and after.
//
// (b) Shape check. For every entity type, the field names and JSON types that desktop itself wrote
//     (every item of a desktop-written .ydiff, every entity of a desktop-written Budget.yfull),
//     learned by `deriveShapes*`. A generated item with an unknown, missing or mistyped field fails.
//     Dollar Duty's own devices are never learned from.
//
// A shape check is only as good as the oracle behind it, so the result says which parts the oracle
// could not judge (`unverified`). The tests list those explicitly; "the oracle is silent" is never
// reported as a pass.
import { inflateRawSync } from 'node:zlib';
import type { BrowseIO, SyncIO } from '../../src/engine/sync';
import {
  DOLLAR_DUTY_CLIENT_ID,
  CURRENT_DATA_VERSION,
  DERIVED_FIELDS,
  type DeviceFile,
  type Entity,
  formatVV,
  get,
  join,
  OMITTED_WHEN_FALSY,
  parseDeviceFile as parseDevice,
  parseDiffName as parseDiffFileName,
  parseStamp,
  parseVV,
  readDevices as readFolder,
  readFull,
  SEPARATE_CHILDREN,
} from './ynab4-files';

// ---------------------------------------------------------------------------------------------
// Shapes

export type JsonType = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';

export interface FieldShape {
  types: JsonType[];
  /** In how many of the type's instances the field was present. */
  count: number;
}

export interface EntityShape {
  /**
   * 'diff': learned from items of desktop-written .ydiff files, which write every field, so the field
   * list is complete. 'snapshot': learned from Budget.yfull only, which leaves out falsy fields (M6),
   * so a field it has never shown may still exist.
   */
  source: 'diff' | 'snapshot';
  instances: number;
  fields: Record<string, FieldShape>;
}

/** Entity type → shape. The device file is the synthetic type `deviceFile`. */
export type Shapes = Record<string, EntityShape>;

export const DEVICE_FILE_TYPE = 'deviceFile';

const jsonType = (v: unknown): JsonType => (v === null ? 'null' : Array.isArray(v) ? 'array' : (typeof v as JsonType));

interface Acc {
  instances: number;
  fields: Map<string, { types: Set<JsonType>; count: number }>;
}

export class ShapeBuilder {
  private readonly diff = new Map<string, Acc>();
  private readonly snap = new Map<string, Acc>();
  /** Instances seen, by entity type, for reports. */
  readonly census = new Map<string, number>();

  addSnapshotEntity(e: Entity) {
    this.add(this.snap, e);
  }

  addDiffItem(e: Entity) {
    this.add(this.diff, e);
  }

  addDeviceFile(d: DeviceFile) {
    this.add(this.diff, { ...d, entityType: DEVICE_FILE_TYPE, entityId: d.shortDeviceId });
  }

  private add(into: Map<string, Acc>, e: Entity) {
    const type = e.entityType;
    let acc = into.get(type);
    if (!acc) {
      acc = { instances: 0, fields: new Map() };
      into.set(type, acc);
    }
    acc.instances++;
    this.census.set(type, (this.census.get(type) ?? 0) + 1);
    const children = new Set((SEPARATE_CHILDREN[type] ?? []).map((c) => c.property));
    for (const [k, v] of Object.entries(e)) {
      if (DERIVED_FIELDS.has(k) || children.has(k)) continue;
      let f = acc.fields.get(k);
      if (!f) {
        f = { types: new Set(), count: 0 };
        acc.fields.set(k, f);
      }
      f.types.add(jsonType(v));
      f.count++;
      // Embedded children (subTransactions, matchedTransactions) are entities with a shape of their own.
      if (Array.isArray(v))
        for (const c of v)
          if (c && typeof c === 'object' && typeof (c as Entity).entityType === 'string') this.add(into, c as Entity);
    }
  }

  build(): Shapes {
    // Fields every desktop-written diff item has, whatever its type (isTombstone, entityVersion, ...).
    // A type known only from Budget.yfull still has them in its diff items, though yfull omits the falsy ones.
    let common: Map<string, Set<JsonType>> | undefined;
    for (const [type, acc] of this.diff) {
      if (type === DEVICE_FILE_TYPE) continue;
      const mine = new Map([...acc.fields].filter(([, f]) => f.count === acc.instances).map(([k, f]) => [k, f.types]));
      if (!common) common = mine;
      else for (const k of [...common.keys()]) if (!mine.has(k)) common.delete(k);
      for (const [k, t] of mine) if (common.has(k)) for (const x of t) common.get(k)!.add(x);
    }
    const out: Shapes = {};
    for (const type of new Set([...this.diff.keys(), ...this.snap.keys()])) {
      const d = this.diff.get(type);
      const s = this.snap.get(type);
      const primary = d ?? s!;
      const fields = new Map<string, { types: Set<JsonType>; count: number }>();
      for (const [k, f] of primary.fields) fields.set(k, { types: new Set(f.types), count: f.count });
      // Types seen in the snapshot widen what a field may hold; a field only the snapshot has is optional.
      for (const [k, f] of s && d ? s.fields : []) {
        const own = fields.get(k) ?? { types: new Set<JsonType>(), count: 0 };
        for (const t of f.types) own.types.add(t);
        fields.set(k, own);
      }
      if (!d && type !== DEVICE_FILE_TYPE) {
        for (const [k, t] of common ?? []) {
          const own = fields.get(k) ?? { types: new Set<JsonType>(), count: 0 };
          for (const x of t) own.types.add(x);
          fields.set(k, own);
        }
      }
      out[type] = {
        source: d ? 'diff' : 'snapshot',
        instances: primary.instances,
        fields: Object.fromEntries(
          [...fields]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, f]) => [k, { types: [...f.types].sort(), count: f.count }]),
        ),
      };
    }
    return out;
  }
}

/** A claim on one of Dollar Duty's devices (src/engine/sync/adopt.ts). */
const CLAIM_NAME = /^claim-\d+\.json$/;

/** A device file written by YNAB 4 desktop itself (not Dollar Duty, not the YNAB mobile apps). */
export const isDesktopDevice = (d: DeviceFile) =>
  /^Desktop/i.test(String(d.deviceType ?? '')) && !isDollarDutyDevice(d);

/** A device file this app wrote (src/engine/sync/client.ts: its clientId). YNAB's phone apps and retired
 *  prototypes ("YNAB4 Mobile Web") are neither this nor desktop: their files are history Dollar Duty cannot change. */
export const isDollarDutyDevice = (d: DeviceFile) => d.clientId === DOLLAR_DUTY_CLIENT_ID;

export interface DerivedShapes {
  shapes: Shapes;
  census: Map<string, number>;
  /** Files the shapes were learned from, and ones that were skipped. */
  read: string[];
  skipped: { path: string; reason: string }[];
}

/**
 * Learns shapes from the budget folders `budgetPaths` (.ynab4 folders, e.g. real copies):
 * only devices that `isDesktop` accepts are read, each one's Budget.yfull and .ydiff files and its
 * device file.
 */
export async function deriveShapesFromBudgets(
  io: SyncIO,
  budgetPaths: string[],
  isDesktop: (d: DeviceFile) => boolean = isDesktopDevice,
): Promise<DerivedShapes> {
  const builder = new ShapeBuilder();
  const read: string[] = [];
  const skipped: DerivedShapes['skipped'] = [];
  for (const budgetPath of budgetPaths) {
    const state = await readFolder(io, budgetPath);
    for (const { device, file } of state.devices) {
      if (!isDesktop(device)) {
        skipped.push({
          path: join(state.dataPath, 'devices', file),
          reason: `not a desktop device (${device.deviceType ?? '?'}, ${device.YNABVersion ?? '?'})`,
        });
        continue;
      }
      builder.addDeviceFile(device);
      read.push(join(state.dataPath, 'devices', file));
      const folder = join(state.dataPath, device.deviceGUID);
      for (const name of await io.list(folder)) {
        const path = join(folder, name);
        try {
          if (name === 'Budget.yfull') {
            for (const e of readFull(await io.read(path)).entities.values()) builder.addSnapshotEntity(e);
          } else if (parseDiffFileName(name) && !/conflicted copy/i.test(name)) {
            const raw = JSON.parse(await io.read(path)) as { items?: Entity[] };
            if (!Array.isArray(raw.items)) throw new Error('no items');
            for (const item of raw.items) builder.addDiffItem(item);
          } else continue;
          read.push(path);
        } catch (e) {
          skipped.push({ path, reason: String(e) });
        }
      }
    }
  }
  return { shapes: builder.build(), census: builder.census, read, skipped };
}

// ---------------------------------------------------------------------------------------------
// Findings

export interface Finding {
  /** 'violation' always fails. 'unverified' means the oracle cannot judge it. */
  severity: 'violation' | 'unverified';
  kind:
    | 'outside-allowlist'
    | 'overwrite'
    | 'unreadable'
    | 'envelope'
    | 'child-list'
    | 'unknown-field'
    | 'missing-field'
    | 'wrong-type'
    | 'no-shape';
  where: string;
  message: string;
  /** Stable name for allow-lists of unverified findings, e.g. "monthlyBudget.note". */
  key: string;
}

export class ProtocolViolation extends Error {
  constructor(readonly findings: Finding[]) {
    super(`Protocol violation:\n${findings.map((f) => `  - ${f.where}: ${f.message}`).join('\n')}`);
  }
}

const violation = (kind: Finding['kind'], where: string, message: string, key = `${kind}`): Finding => ({
  severity: 'violation',
  kind,
  where,
  message,
  key,
});

// Reference types are nullable in ActionScript, so a null where desktop wrote a string, array or
// object is a value desktop can read. Numbers and booleans are not.
function typeAllowed(f: FieldShape, t: JsonType): boolean {
  if (f.types.every((x) => x === 'null')) return true; // only ever seen null: its type is not observable
  if (f.types.includes(t)) return true;
  return t === 'null' && f.types.some((x) => x === 'string' || x === 'array' || x === 'object');
}

/** Checks one item (or embedded child, or device file) against the shape of its entity type. */
export function checkItem(shapes: Shapes, item: Entity, where: string): Finding[] {
  const type = item.entityType;
  const at = `${where} (${type} ${item.entityId})`;
  const shape = shapes[type];
  if (!shape)
    return [
      {
        severity: 'unverified',
        kind: 'no-shape',
        where: at,
        key: type,
        message: `no desktop-written ${type} in the oracle, so its fields cannot be checked`,
      },
    ];
  const out: Finding[] = [];
  for (const c of SEPARATE_CHILDREN[type] ?? []) {
    if (c.property in item)
      out.push(
        violation(
          'child-list',
          at,
          `carries "${c.property}", which is replicated as separate ${c.childType} entities (spec A9)`,
          `${type}.${c.property}`,
        ),
      );
  }
  for (const [k, v] of Object.entries(item)) {
    if ((SEPARATE_CHILDREN[type] ?? []).some((c) => c.property === k)) continue;
    const f = shape.fields[k];
    if (!f) {
      const key = `${type}.${k}`;
      out.push(
        shape.source === 'diff'
          ? violation('unknown-field', at, `field "${k}" is not one desktop writes for a ${type}`, key)
          : {
              severity: 'unverified',
              kind: 'unknown-field',
              where: at,
              key,
              message: `field "${k}" was never seen in a ${type} (the oracle is a snapshot, which leaves out falsy fields)`,
            },
      );
      continue;
    }
    if (v === undefined) continue; // dropped by JSON.stringify; reported as missing below if required
    if (!typeAllowed(f, jsonType(v)))
      out.push(
        violation('wrong-type', at, `"${k}" is ${jsonType(v)}, desktop writes ${f.types.join('|')}`, `${type}.${k}`),
      );
    if (Array.isArray(v)) {
      v.forEach((c, i) => {
        if (c && typeof c === 'object' && typeof (c as Entity).entityType === 'string')
          out.push(...checkItem(shapes, c as Entity, `${at}.${k}[${i}]`));
      });
    }
  }
  for (const [k, f] of Object.entries(shape.fields)) {
    // Fields Budget.yfull omits when falsy (M6) are absent in desktop's own files too, so absence is not an error for them.
    if (f.count === shape.instances && !OMITTED_WHEN_FALSY.has(k) && item[k] === undefined) {
      out.push(
        violation('missing-field', at, `field "${k}" is missing, desktop writes it in every ${type}`, `${type}.${k}`),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Files

/** Top-level keys of a desktop-written .ydiff (see the fixture's A-63_A-67.ydiff and spec §file formats). */
const DIFF_KEYS = [
  'budgetDataGUID',
  'dataVersion',
  'deviceGUID',
  'endVersion',
  'formatVersion',
  'items',
  'publishTime',
  'shortDeviceId',
  'startVersion',
];

/** publishTime as desktop writes it: ActionScript's Date.toString() (SyncDiff.as), e.g. "Sun Oct 18 16:58:44 GMT+0530 2026". */
const AS3_DATE =
  /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2} \d\d:\d\d:\d\d GMT[+-]\d{4} \d{4}$/;

export interface DiffExpectation {
  /** The writer: the short id and GUID the diff has to name, and the folder it has to be in. */
  shortDeviceId?: string;
  deviceGUID?: string;
}

/**
 * The protocol rules of a .ydiff that do not depend on what the entities are: the file name agrees
 * with the contents, the versions move forward from this device only, every item is stamped by this
 * device inside that range, and nothing is listed twice. Applies to any entity type.
 */
export function checkDiffEnvelope(fileName: string, content: string, expect: DiffExpectation = {}): Finding[] {
  const where = fileName;
  const name = parseDiffFileName(fileName);
  if (!name) return [violation('envelope', where, 'file name is not "<start vector>_<writer>-<counter>.ydiff"')];
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(content);
  } catch (e) {
    return [violation('unreadable', where, `not JSON: ${e}`)];
  }
  const out: Finding[] = [];
  const bad = (m: string) => out.push(violation('envelope', where, m));
  for (const k of DIFF_KEYS) if (!(k in raw)) bad(`missing "${k}"`);
  for (const k of Object.keys(raw)) if (!DIFF_KEYS.includes(k)) bad(`unknown top-level key "${k}"`);
  if (raw.dataVersion !== CURRENT_DATA_VERSION)
    bad(`dataVersion is ${JSON.stringify(raw.dataVersion)}, desktop 4.2 writes "${CURRENT_DATA_VERSION}"`);
  if (typeof raw.publishTime !== 'string' || !AS3_DATE.test(raw.publishTime))
    bad(
      `publishTime ${JSON.stringify(raw.publishTime)} is not in desktop's form ("Sun Oct 18 16:58:44 GMT+0530 2026")`,
    );
  const own = name.device;
  if (raw.shortDeviceId !== own)
    bad(`shortDeviceId ${JSON.stringify(raw.shortDeviceId)} differs from the writer in the file name (${own})`);
  if (expect.shortDeviceId && own !== expect.shortDeviceId)
    bad(`written by device ${own}, not ${expect.shortDeviceId}`);
  if (expect.deviceGUID && raw.deviceGUID !== expect.deviceGUID)
    bad(`deviceGUID ${JSON.stringify(raw.deviceGUID)} is not this device's (${expect.deviceGUID})`);
  const start = parseVV(raw.startVersion as string);
  const end = parseVV(raw.endVersion as string);
  if (!start || !end) {
    bad('startVersion/endVersion unreadable');
    return out;
  }
  if (formatVV(start) !== formatVV(name.start)) bad(`startVersion ${raw.startVersion} differs from the file name`);
  if (formatVV(end) !== formatVV(name.end))
    bad(`endVersion ${raw.endVersion} differs from the version the file name implies (${formatVV(name.end)})`);
  if (get(end, own) <= get(start, own))
    bad(`the writer's counter does not advance (${get(start, own)} → ${get(end, own)})`);
  if (!Array.isArray(raw.items)) {
    bad('items is not a list');
    return out;
  }
  const seen = new Set<string>();
  for (const [i, item] of (raw.items as Entity[]).entries()) {
    const at = `items[${i}] ${item?.entityId}`;
    if (!item || typeof item.entityId !== 'string' || !item.entityId) {
      bad(`${at}: no entityId`);
      continue;
    }
    if (typeof item.entityType !== 'string') bad(`${at}: no entityType`);
    if (seen.has(item.entityId)) bad(`${at}: listed twice`);
    seen.add(item.entityId);
    for (const k of ['isTombstone', 'isResolvedConflict', 'madeWithKnowledge'])
      if (!(k in item)) bad(`${at}: missing "${k}"`);
    try {
      const s = parseStamp(String(item.entityVersion));
      if (s.device !== own) bad(`${at}: stamped ${item.entityVersion}, not by the writer ${own}`);
      else if (s.counter <= get(start, own) || s.counter > get(end, own))
        bad(`${at}: stamp ${item.entityVersion} is outside this diff's range`);
    } catch {
      bad(`${at}: entityVersion ${JSON.stringify(item.entityVersion)} is not a version`);
    }
  }
  return out;
}

/** The app's own dollar-duty.json: JSON, naming rules the app knows. */
function checkRulesFile(path: string, content: string): Finding[] {
  const findings: Finding[] = [];
  let data: unknown = null;
  try {
    data = JSON.parse(content);
  } catch {
    findings.push(violation('unreadable', path, 'dollar-duty.json is not JSON'));
  }
  const rules =
    data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>).rules : undefined;
  if (data !== null && rules !== 'ynab4' && rules !== 'nynab')
    findings.push(violation('envelope', path, `rules ${JSON.stringify(rules)} is not one the app knows`));
  return findings;
}

/** Envelope rules plus, when `shapes` is given, the shape of every item. */
export function checkDiffFile(
  fileName: string,
  content: string,
  shapes: Shapes | null,
  expect: DiffExpectation = {},
): Finding[] {
  const out = checkDiffEnvelope(fileName, content, expect);
  if (shapes && !out.some((f) => f.kind === 'unreadable')) {
    for (const [i, item] of ((JSON.parse(content).items as Entity[] | undefined) ?? []).entries())
      out.push(...checkItem(shapes, item, `${fileName} items[${i}]`));
  }
  return out;
}

/** A .ydevice file: readable the way desktop reads it, and the same fields desktop's own device files have. */
export function checkDeviceFile(fileName: string, content: string, shapes: Shapes | null): Finding[] {
  let d: DeviceFile;
  try {
    d = parseDevice(content);
  } catch (e) {
    return [violation('unreadable', fileName, `desktop could not read this device file: ${e}`)];
  }
  const out: Finding[] = [];
  const letter = /^([A-Z0-9])\.ydevice$/.exec(fileName)?.[1];
  if (!letter)
    out.push(
      violation(
        'envelope',
        fileName,
        'device file names are one capital letter or digit (desktop ignores longer ones)',
      ),
    );
  else if (d.shortDeviceId !== letter)
    out.push(violation('envelope', fileName, `names itself ${JSON.stringify(d.shortDeviceId)}, not ${letter}`));
  // Desktop leaves highestDataVersionImported null until it imports a diff (VOToSyncDiffBridge.as), and never claims a newer data version than its own.
  const hdvi = d.highestDataVersionImported;
  const older = (v: string) =>
    /^\d+(\.\d+)*$/.test(v) &&
    v
      .split('.')
      .map(Number)
      .reduce((c, n, i) => c || n - (Number(CURRENT_DATA_VERSION.split('.')[i]) || 0), 0) <= 0;
  if (hdvi != null && (typeof hdvi !== 'string' || !older(hdvi)))
    out.push(
      violation(
        'envelope',
        fileName,
        `highestDataVersionImported is ${JSON.stringify(hdvi)}; desktop writes null or a version up to "${CURRENT_DATA_VERSION}"`,
      ),
    );
  // The one field desktop does not write. SyncDevice.fromUntypedObject copies the fields it knows by name, so it never
  // reads clientId, and desktop rewrites only its own device file, so it never drops it.
  const { clientId, ...desktopFields } = d;
  if (clientId !== undefined && clientId !== DOLLAR_DUTY_CLIENT_ID)
    out.push(violation('envelope', fileName, `clientId is ${JSON.stringify(clientId)}, not Dollar Duty's`));
  if (shapes)
    out.push(
      ...checkItem(shapes, { ...desktopFields, entityType: DEVICE_FILE_TYPE, entityId: d.shortDeviceId }, fileName),
    );
  return out;
}

/** A Budget.yfull desktop can load: JSON with its budget's metadata, its knowledge, and a version on every entity. */
export function checkFullFile(fileName: string, content: string): Finding[] {
  let full: ReturnType<typeof readFull>;
  try {
    full = readFull(content);
  } catch (e) {
    return [violation('unreadable', fileName, `not a budget file desktop can read: ${e}`)];
  }
  const out: Finding[] = [];
  if (!parseVV(full.knowledge))
    out.push(
      violation(
        'envelope',
        fileName,
        `fileMetaData.currentKnowledge is ${JSON.stringify(full.knowledge)}, not a version vector`,
      ),
    );
  if (![...full.entities.values()].some((e) => e.entityType === 'budgetMetaData'))
    out.push(violation('envelope', fileName, 'has no budgetMetaData'));
  for (const e of full.entities.values())
    if (e.entityType !== 'budgetMetaData' && typeof e.entityVersion !== 'string')
      out.push(violation('envelope', fileName, `${e.entityId} has no entityVersion`));
  return out;
}

/**
 * A .y4backup restoreFromBackup can read: a zip (read here with Node's own inflate, not the app's) holding one
 * "<knowledge>.ynab4" whose knowledge is its name's, and at most the device's budgetSettings.ybsettings besides.
 */
export async function checkBackup(fileName: string, bytes: Uint8Array): Promise<Finding[]> {
  let entries: { name: string; data: Buffer }[];
  try {
    entries = unzip(bytes);
  } catch (e) {
    return [violation('unreadable', fileName, `not a zip desktop can read: ${e}`)];
  }
  const budgets = entries.filter((e) => e.name.endsWith('.ynab4'));
  const others = entries.filter((e) => !e.name.endsWith('.ynab4') && e.name !== 'budgetSettings.ybsettings');
  if (budgets.length !== 1)
    return [violation('envelope', fileName, `holds ${budgets.length} budget files; restoreFromBackup takes one`)];
  if (others.length)
    return [
      violation(
        'envelope',
        fileName,
        `holds ${others.map((o) => o.name).join(', ')}, which desktop never puts in a backup`,
      ),
    ];
  const out = checkFullFile(budgets[0].name, budgets[0].data.toString('utf8'));
  const knowledge = readFull(budgets[0].data.toString('utf8')).knowledge;
  if (`${knowledge}.ynab4` !== budgets[0].name)
    out.push(violation('envelope', fileName, `the budget file is named ${budgets[0].name} but holds ${knowledge}`));
  return out;
}

/** A zip's entries, read with Node's own inflate, not the app's. Throws on a file that is not a zip. */
function unzip(bytes: Uint8Array): { name: string; data: Buffer }[] {
  const entries: { name: string; data: Buffer }[] = [];
  const buf = Buffer.from(bytes);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('no end of central directory');
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const packed = buf.subarray(start, start + size);
    entries.push({ name, data: method === 8 ? inflateRawSync(packed) : packed });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

// ---------------------------------------------------------------------------------------------
// Write allowlist

export interface Own {
  deviceGUID: string;
  /** Learned from the device file when this device registers. */
  shortDeviceId?: string;
}

export interface ValidatingIOOptions {
  /** Shapes to check items against; null checks the protocol rules only. */
  shapes: Shapes | null;
  /** This device, when it is already registered. A device that registers during the run is learned. */
  own?: Own;
  /**
   * What to do with findings the oracle cannot judge: 'fail' throws like a violation, 'collect'
   * keeps them in `unverified` for the caller to assert on.
   */
  unverified: 'fail' | 'collect';
  /**
   * What beyond its device file and diffs this device may write, each checked: `backups` its own Backup_*.y4backup in
   * the budget folder and the removal of old ones (desktop's retention); `restore` a new data folder holding its device
   * file and Budget.yfull, and Budget.ymeta pointing at it (desktop's Load Another Version); `exports` a CSV or QIF
   * file in the Exports folder beside the budget's folder (desktop's File → Export), never a file it did not write;
   * `create` a new budget folder, as desktop's Create New Budget writes one: its device file as A in a new "data1~<hex>",
   * its Budget.yfull, readme.txt and Budget.ymeta last, each created, never written over; `snapshot` its own Budget.yfull
   * as it syncs (src/engine/sync/snapshot.ts): in its own folder of the data folder it is registered in, holding exactly
   * what its device file says the device knows, and named by its device file only once it is there; `cleanup` the
   * deletion of old diffs (snapshot.ts cleanUpDiffs): only a .ydiff in a registered device's folder of the data folder
   * this device is registered in, whose end the full file this device's device file names already covers, and only
   * while that file is there, and only once an archive of this device's holds it byte for byte; with it, the archive itself
   * (OldDiffs_<time>_<knowledge>.zip in its own folder, holding exactly diffs in the folder as they are), and the removal
   * of an archive other than the newest that this device's full file and another device's both cover; `heal` the
   * diffs an archive of this device's holds, put back where they were, exactly as archived; `rules` the app's own
   * dollar-duty.json beside a budget's Budget.ymeta (src/engine/sync/rules-file.ts), which desktop never reads: a JSON
   * object whose "rules" is one the app knows; `targets` the app's own dollar-duty.targets.<this device's GUID>.json there
   * too (src/engine/sync/entries-file.ts): this device's file only, a JSON object of a version the app knows; `views` its
   * dollar-duty.views.<this device's GUID>.json, alike, and `loans`, `payees`, `flags`, `lines`, `formats`,
   * `schedules` and `settings` theirs. Off unless a run asks.
   */
  may?: {
    backups?: boolean;
    restore?: boolean;
    exports?: boolean;
    create?: boolean;
    snapshot?: boolean;
    cleanup?: boolean;
    heal?: boolean;
    rules?: boolean;
    targets?: boolean;
    views?: boolean;
    loans?: boolean;
    payees?: boolean;
    flags?: boolean;
    lines?: boolean;
    formats?: boolean;
    schedules?: boolean;
    settings?: boolean;
    renameOrDelete?: boolean;
  };
}

/** The app's per-device files beside a budget (src/engine/sync/entries-file.ts), each allowed by its own `may`. */
const SIDECARS = ['targets', 'views', 'loans', 'payees', 'flags', 'lines', 'formats', 'schedules', 'settings'] as const;

const ARCHIVE_NAME = /^OldDiffs_(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})_([A-Za-z0-9,-]+)\.zip$/;
const BACKUP_NAME = /^Backup_(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})_([A-Z0-9])_([0-9A-F-]+)\.y4backup$/;

/** A SyncIO that only lets this device write its own files, and checks every one it lets through. */
export class ValidatingIO implements BrowseIO {
  readonly writes: { op: 'write' | 'create' | 'remove'; path: string }[] = [];
  /** The data folder this device registered in by restoring, if it did. */
  private restoredData: string | null = null;
  /** The data folder this device's own device file is in, once it writes it. */
  private ownData: string | null = null;
  /** The budget this run is creating (`may.create`), and which of its files it wrote so far. */
  private creating: { budget: string; data: string; wrote: Set<string> } | null = null;
  readonly unverified: Finding[] = [];
  own: Own | undefined;
  /** Whether this run read another device's diff: desktop sets highestDataVersionImported only on importing one (VOToSyncDiffBridge.as:375). */
  private readForeignDiff = false;

  constructor(
    private readonly inner: SyncIO,
    private readonly opts: ValidatingIOOptions,
  ) {
    this.own = opts.own && { ...opts.own };
  }

  list(path: string) {
    return this.inner.list(path);
  }

  read(path: string) {
    const parts = path.split('/').filter(Boolean);
    if (/\.ydiff$/.test(path) && parts[parts.length - 2] !== this.own?.deviceGUID) this.readForeignDiff = true;
    return this.inner.read(path);
  }

  /** Browsing writes nothing, so it goes straight through (an empty folder where the store can't browse). */
  entries(path: string) {
    const inner = this.inner as Partial<BrowseIO>;
    return inner.entries ? inner.entries(path) : Promise.resolve([]);
  }

  async write(path: string, content: string) {
    await this.check('write', path, content);
    return this.inner.write(path, content);
  }

  async create(path: string, content: string) {
    await this.check('create', path, content);
    return this.inner.create(path, content);
  }

  readBytes(path: string) {
    return (this.inner as BrowseIO).readBytes(path);
  }

  /** Only this device's own backup, in the budget folder: a zip holding one budget file named for its knowledge. */
  async createBytes(path: string, content: Uint8Array) {
    const parts = path.split('/').filter(Boolean);
    const file = parts[parts.length - 1] ?? '';
    const findings: Finding[] = [];
    if (this.opts.may?.cleanup && ARCHIVE_NAME.test(file)) {
      const archived = await this.checkArchive(path, content);
      if (archived.length) throw new ProtocolViolation(archived);
      this.writes.push({ op: 'create', path });
      return (this.inner as BrowseIO).createBytes(path, content);
    }
    const name = BACKUP_NAME.exec(file);
    if (!this.opts.may?.backups) findings.push(violation('outside-allowlist', path, 'this run may not write backups'));
    else if (!name || !/\.ynab4$/.test(parts[parts.length - 2] ?? ''))
      findings.push(
        violation('outside-allowlist', path, 'a backup is Backup_<time>_<letter>_<GUID>.y4backup in the budget folder'),
      );
    else if (!this.own?.shortDeviceId || name[2] !== this.own.shortDeviceId || name[3] !== this.own.deviceGUID)
      findings.push(
        violation(
          'outside-allowlist',
          path,
          `not this device's backup (${this.own?.shortDeviceId}, ${this.own?.deviceGUID})`,
        ),
      );
    else findings.push(...(await checkBackup(file, content)));
    if (findings.length) throw new ProtocolViolation(findings);
    this.writes.push({ op: 'create', path });
    return (this.inner as BrowseIO).createBytes(path, content);
  }

  /**
   * Only a backup, as desktop's retention deletes them (SnapshotUtilities.deleteExistingBackupsAccordingToSchedule), or
   * with `may.cleanup` an old diff this device's own full file covers.
   */
  async remove(path: string) {
    const parts = path.split('/').filter(Boolean);
    if (this.opts.may?.cleanup && /\.ydiff$/i.test(path)) {
      const findings = await this.checkDiffRemoval(path);
      const slash = path.lastIndexOf('/');
      const folder = path.slice(0, slash);
      const dataPath = folder.slice(0, folder.lastIndexOf('/'));
      if (
        !findings.length &&
        (await this.archivedText(dataPath, path.slice(dataPath.length + 1))) !== (await this.inner.read(path))
      )
        findings.push(violation('outside-allowlist', path, "no archive of this device's holds this diff as it is"));
      if (findings.length) throw new ProtocolViolation(findings);
      this.writes.push({ op: 'remove', path });
      return (this.inner as BrowseIO).remove(path);
    }
    if (this.opts.may?.cleanup && ARCHIVE_NAME.test(parts[parts.length - 1] ?? '')) {
      const findings = await this.checkArchiveRemoval(path);
      if (findings.length) throw new ProtocolViolation(findings);
      this.writes.push({ op: 'remove', path });
      return (this.inner as BrowseIO).remove(path);
    }
    if (
      !this.opts.may?.backups ||
      !BACKUP_NAME.test(parts[parts.length - 1] ?? '') ||
      !/\.ynab4$/.test(parts[parts.length - 2] ?? '')
    ) {
      throw new ProtocolViolation([
        violation('outside-allowlist', path, 'Dollar Duty may only delete backups, and only in a run that keeps them'),
      ]);
    }
    this.writes.push({ op: 'remove', path });
    return (this.inner as BrowseIO).remove(path);
  }

  /** A whole budget renamed: only in a run that allows it, and only a budget folder to another name beside it. */
  async moveFolder(from: string, to: string) {
    const budget = /\.ynab4$/i;
    if (
      !this.opts.may?.renameOrDelete ||
      !budget.test(from) ||
      !budget.test(to) ||
      from.slice(0, from.lastIndexOf('/')) !== to.slice(0, to.lastIndexOf('/'))
    ) {
      throw new ProtocolViolation([
        violation(
          'outside-allowlist',
          from,
          'Dollar Duty may only rename a budget folder, and only in a run that allows it',
        ),
      ]);
    }
    return (this.inner as BrowseIO).moveFolder(from, to);
  }

  /** A whole budget deleted: only in a run that allows it, and only a budget folder. */
  async removeFolder(path: string) {
    if (!this.opts.may?.renameOrDelete || !/\.ynab4$/i.test(path)) {
      throw new ProtocolViolation([
        violation(
          'outside-allowlist',
          path,
          'Dollar Duty may only delete a budget folder, and only in a run that allows it',
        ),
      ]);
    }
    return (this.inner as BrowseIO).removeFolder(path);
  }

  /** Each archive's entries, read once: an archive is created once and never written over. */
  private readonly archives = new Map<string, Map<string, string>>();

  /** The text an archive of this device's in `dataPath` holds for `entry` ("<device folder>/<diff file>"), if one does. */
  private async archivedText(dataPath: string, entry: string): Promise<string | null> {
    if (!this.own) return null;
    const folder = join(dataPath, this.own.deviceGUID);
    for (const file of await this.inner.list(folder)) {
      if (!ARCHIVE_NAME.test(file)) continue;
      const path = join(folder, file);
      if (!this.archives.has(path))
        this.archives.set(
          path,
          new Map(unzip(await (this.inner as BrowseIO).readBytes(path)).map((e) => [e.name, e.data.toString('utf8')])),
        );
      const text = this.archives.get(path)?.get(entry);
      if (text !== undefined) return text;
    }
    return null;
  }

  /** The devices registered in a data folder, as their files say. */
  private async devicesIn(dataPath: string): Promise<DeviceFile[]> {
    const out: DeviceFile[] = [];
    for (const f of await this.inner.list(join(dataPath, 'devices'))) {
      try {
        out.push(parseDevice(await this.inner.read(join(dataPath, 'devices', f))));
      } catch {}
    }
    return out;
  }

  /** The knowledge a device's full file holds, when its device file names it and the file reads as that. */
  private async fullFileOf(dataPath: string, d: DeviceFile): Promise<Map<string, number> | null> {
    if (!d.hasFullKnowledge || !d.knowledgeInFullBudgetFile) return null;
    try {
      if (
        readFull(await this.inner.read(join(dataPath, d.deviceGUID, 'Budget.yfull'))).knowledge !==
        d.knowledgeInFullBudgetFile
      )
        return null;
    } catch {
      return null;
    }
    return parseVV(d.knowledgeInFullBudgetFile);
  }

  /** An archive: in this device's own folder, named for the join of its diffs' ends, holding diffs in the folder exactly as they are. */
  private async checkArchive(path: string, content: Uint8Array): Promise<Finding[]> {
    const no = (why: string) => [violation('outside-allowlist', path, why)];
    const parts = path.split('/').filter(Boolean);
    const name = ARCHIVE_NAME.exec(parts[parts.length - 1] ?? '');
    if (!name || !this.own || parts[parts.length - 2] !== this.own.deviceGUID)
      return no("an archive is OldDiffs_<time>_<knowledge>.zip in this device's own folder");
    const dataPath = path.slice(0, path.lastIndexOf('/', path.lastIndexOf('/') - 1));
    const registered = new Set((await this.devicesIn(dataPath)).map((d) => d.deviceGUID));
    if (!registered.has(this.own.deviceGUID)) return no("this device is not registered in the archive's data folder");
    let entries: { name: string; data: Buffer }[];
    try {
      entries = unzip(content);
    } catch (e) {
      return no(`not a zip: ${e}`);
    }
    if (!entries.length) return no('an empty archive');
    const upTo = new Map<string, number>();
    for (const e of entries) {
      const [folder, file, ...more] = e.name.split('/');
      const diff = file ? parseDiffFileName(file) : null;
      if (more.length || !folder || !diff || !registered.has(folder))
        return no(`holds ${e.name}, not a diff in a registered device's folder`);
      let now: string;
      try {
        now = await this.inner.read(join(dataPath, e.name));
      } catch {
        return no(`holds ${e.name}, which is not in the folder`);
      }
      if (now !== e.data.toString('utf8')) return no(`holds ${e.name} other than it is in the folder`);
      for (const [device, counter] of diff.end) upTo.set(device, Math.max(upTo.get(device) ?? 0, counter));
    }
    if (formatVV(upTo) !== name[2]) return no(`named for ${name[2]}, but its diffs end at ${formatVV(upTo)}`);
    return [];
  }

  /** An archive of this device's, not its newest, whose every diff both this device's full file and another device's cover. */
  private async checkArchiveRemoval(path: string): Promise<Finding[]> {
    const no = (why: string) => [violation('outside-allowlist', path, why)];
    const parts = path.split('/').filter(Boolean);
    const file = parts[parts.length - 1] ?? '';
    const folder = path.slice(0, path.lastIndexOf('/'));
    const dataPath = folder.slice(0, folder.lastIndexOf('/'));
    if (!this.own || parts[parts.length - 2] !== this.own.deviceGUID) return no("not an archive of this device's");
    const times = (await this.inner.list(folder)).flatMap((f) => ARCHIVE_NAME.exec(f)?.[1] ?? []).sort();
    if (ARCHIVE_NAME.exec(file)?.[1] === times[times.length - 1]) return no('the newest archive is kept');
    const ends = unzip(await (this.inner as BrowseIO).readBytes(path)).map(
      (e) => parseDiffFileName(e.name.split('/')[1] ?? '')?.end,
    );
    if (ends.some((e) => !e)) return no('holds a file that is not a diff');
    const covers = (k: Map<string, number> | null) =>
      !!k && ends.every((e) => [...(e as Map<string, number>)].every(([d, c]) => get(k, d) >= c));
    const devices = await this.devicesIn(dataPath);
    const own = devices.find((d) => d.deviceGUID === this.own?.deviceGUID);
    if (!own || !covers(await this.fullFileOf(dataPath, own)))
      return no("this device's full file, as named and as read, does not cover it");
    for (const d of devices)
      if (d.deviceGUID !== own.deviceGUID && covers(await this.fullFileOf(dataPath, d))) return [];
    return no("no other device's full file, as named and as read, covers it");
  }

  /** Whether `path` is a diff in a registered device's folder, missing there, that an archive of this device's holds as `content`. */
  private async healing(path: string, content: string): Promise<boolean> {
    const folder = path.slice(0, path.lastIndexOf('/'));
    const dataPath = folder.slice(0, folder.lastIndexOf('/'));
    if (!(await this.devicesIn(dataPath)).some((d) => d.deviceGUID === folder.slice(dataPath.length + 1))) return false;
    if ((await this.inner.list(folder)).includes(path.slice(folder.length + 1))) return false;
    return (await this.archivedText(dataPath, path.slice(dataPath.length + 1))) === content;
  }

  /** Read from the folder as it is, not from what the engine says: the device file, the full file, the folder's devices. */
  private async checkDiffRemoval(path: string): Promise<Finding[]> {
    const no = (why: string) => [violation('outside-allowlist', path, why)];
    const slash = path.lastIndexOf('/');
    const folder = path.slice(0, slash);
    const dataPath = folder.slice(0, folder.lastIndexOf('/'));
    const name = parseDiffFileName(path.slice(slash + 1));
    if (!name) return no('not a diff file name');
    if (!this.own?.shortDeviceId) return no('this device has not registered, so it has no full file to clean up from');
    let own: DeviceFile;
    try {
      own = parseDevice(await this.inner.read(join(dataPath, 'devices', `${this.own.shortDeviceId}.ydevice`)));
    } catch (e) {
      return no(`this device's device file is not in the diff's data folder: ${e}`);
    }
    if (own.deviceGUID !== this.own.deviceGUID) return no("the device file under this letter is another device's");
    const full = own.hasFullKnowledge ? parseVV(own.knowledgeInFullBudgetFile) : null;
    if (!full) return no("this device's device file names no full file");
    if (!(await this.inner.list(join(dataPath, this.own.deviceGUID))).includes('Budget.yfull'))
      return no("this device's full file is not in the folder");
    const devices = await this.inner.list(join(dataPath, 'devices'));
    let registered = false;
    for (const f of devices) {
      try {
        if (
          parseDevice(await this.inner.read(join(dataPath, 'devices', f))).deviceGUID ===
          folder.slice(folder.lastIndexOf('/') + 1)
        )
          registered = true;
      } catch {}
    }
    if (!registered) return no("not in a registered device's folder");
    for (const [device, counter] of name.end)
      if (get(full, device) < counter)
        return no(`this device's full file (${own.knowledgeInFullBudgetFile}) does not cover it`);
    return [];
  }

  private async check(op: 'write' | 'create', path: string, content: string) {
    const parts = path.split('/').filter(Boolean);
    const file = parts[parts.length - 1] ?? '';
    const parent = parts[parts.length - 2] ?? '';
    const findings: Finding[] = [];
    let adopt: Own | undefined;

    const dataFolder = parts.slice(0, -2).join('/');
    const segments = path.split('/');
    if (
      this.opts.may?.create &&
      (this.creating
        ? !this.creating.wrote.has('meta') && path.startsWith(`${this.creating.budget}/`)
        : file === 'A.ydevice' && parent === 'devices' && /\.ynab4$/.test(segments.at(-4) ?? ''))
    ) {
      // Creating a budget (src/engine/sync/create-budget.ts), in desktop's order: device file, full file, readme, meta.
      const c = this.creating;
      if (op !== 'create')
        findings.push(violation('overwrite', path, "a new budget's files are created, never written over"));
      if (!c) {
        const budget = segments.slice(0, -3).join('/');
        const data = segments.at(-3) ?? '';
        findings.push(...checkDeviceFile(file, content, this.opts.shapes));
        if (!/^data1~[0-9A-F]{8}$/.test(data))
          findings.push(
            violation('outside-allowlist', path, `a new budget's data folder is "data1~<8 hex>", not ${data}`),
          );
        if (!/^[^~]+~[0-9A-F]{8}\.ynab4$/.test(segments.at(-4) ?? ''))
          findings.push(violation('outside-allowlist', path, 'a new budget\'s folder is "<name>~<8 hex>.ynab4"'));
        if ((await this.entries(budget).catch(() => [])).length > 0)
          findings.push(
            violation('outside-allowlist', path, 'a new budget goes into a folder that does not exist yet'),
          );
        const d = parseDevice(content);
        if (this.own && d.deviceGUID !== this.own.deviceGUID)
          findings.push(violation('outside-allowlist', path, `creating as another device (${d.deviceGUID})`));
        if (!findings.length) {
          this.creating = { budget, data, wrote: new Set(['device']) };
          adopt = { deviceGUID: d.deviceGUID, shortDeviceId: 'A' };
          this.ownData = dataFolder;
        }
      } else if (file === 'Budget.yfull') {
        if (path !== `${c.budget}/${c.data}/${this.own?.deviceGUID}/Budget.yfull`)
          findings.push(
            violation('outside-allowlist', path, "Budget.yfull only in this device's folder of the new data folder"),
          );
        else findings.push(...checkFullFile(file, content));
        c.wrote.add('full');
      } else if (file === 'readme.txt' && path === `${c.budget}/readme.txt`) {
        if (!c.wrote.has('full')) findings.push(violation('envelope', path, 'readme.txt before Budget.yfull'));
        c.wrote.add('readme');
      } else if (file === 'Budget.ymeta' && path === `${c.budget}/Budget.ymeta`) {
        let meta: Record<string, unknown> | null = null;
        try {
          meta = JSON.parse(content);
        } catch {
          findings.push(violation('unreadable', path, 'Budget.ymeta is not JSON'));
        }
        if (meta && meta.relativeDataFolderName !== c.data)
          findings.push(
            violation(
              'outside-allowlist',
              path,
              `Budget.ymeta points at ${String(meta.relativeDataFolderName)}, not the new data folder ${c.data}`,
            ),
          );
        if (!c.wrote.has('full') || !c.wrote.has('readme'))
          findings.push(
            violation(
              'envelope',
              path,
              "Budget.ymeta before the budget's other files: a cut-off create would leave a budget that cannot load",
            ),
          );
        c.wrote.add('meta');
      } else if (this.opts.may?.rules && file === 'dollar-duty.json' && path === `${c.budget}/dollar-duty.json`) {
        // The app's own file (src/engine/sync/rules-file.ts), before Budget.ymeta so the budget never opens on the wrong rules.
        if (!c.wrote.has('readme'))
          findings.push(violation('envelope', path, "dollar-duty.json before the budget's YNAB 4 files"));
        findings.push(...checkRulesFile(path, content));
      } else
        findings.push(
          violation(
            'outside-allowlist',
            path,
            'a new budget holds only its device file, Budget.yfull, readme.txt and Budget.ymeta',
          ),
        );
    } else if (this.opts.may?.rules && file === 'dollar-duty.json') {
      // The app's own file, in a budget's folder beside its Budget.ymeta: desktop lists only the folders there.
      const budget = parts.slice(0, -1).join('/');
      if (!/\.ynab4$/.test(parent) || !(await this.inner.list(`/${budget}`)).includes('Budget.ymeta'))
        findings.push(violation('outside-allowlist', path, "dollar-duty.json only beside a budget's Budget.ymeta"));
      findings.push(...checkRulesFile(path, content));
    } else if (
      SIDECARS.some((k) => this.opts.may?.[k] && file.startsWith(`dollar-duty.${k}.`)) &&
      file.endsWith('.json')
    ) {
      // The app's own targets, views, loans, payees, flags, lines, formats, schedules or settings, one file per device, beside the budget's Budget.ymeta: desktop lists only the folders there.
      const kind = SIDECARS.find((k) => file.startsWith(`dollar-duty.${k}.`)) as (typeof SIDECARS)[number];
      const budget = parts.slice(0, -1).join('/');
      if (!/\.ynab4$/.test(parent) || !(await this.inner.list(`/${budget}`)).includes('Budget.ymeta'))
        findings.push(violation('outside-allowlist', path, `a ${kind} file only beside a budget's Budget.ymeta`));
      if (this.own && file !== `dollar-duty.${kind}.${this.own.deviceGUID}.json`)
        findings.push(violation('outside-allowlist', path, `a device writes only its own ${kind} file`));
      let data: unknown = null;
      try {
        data = JSON.parse(content);
      } catch {
        findings.push(violation('unreadable', path, `a ${kind} file is not JSON`));
      }
      const o = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
      if (data !== null && (o?.version !== 1 || !o[kind] || typeof o[kind] !== 'object'))
        findings.push(violation('envelope', path, `a ${kind} file is { version: 1, ${kind}: {…} }`));
    } else if (this.opts.may?.exports && parent === 'Exports' && /\.(csv|qif)$/.test(file)) {
      // Desktop writes its exports into "Exports" in the folder that holds the budget's own folder: outside any budget.
      if (op !== 'write')
        findings.push(violation('outside-allowlist', path, 'an export is written whole, as desktop writes it'));
      if (parts.some((p) => p.endsWith('.ynab4')))
        findings.push(violation('outside-allowlist', path, 'an export inside a budget folder'));
      else if (!(await this.inner.list(path.slice(0, path.lastIndexOf('/Exports/')))).some((n) => n.endsWith('.ynab4')))
        findings.push(violation('outside-allowlist', path, 'Exports is only beside a budget folder'));
      if (!this.writes.some((w) => w.path === path)) {
        let existing = false;
        try {
          await this.inner.read(path);
          existing = true;
        } catch {
          // a new file
        }
        if (existing) findings.push(violation('overwrite', path, 'replaces an export this device did not write'));
      }
      if (!content.startsWith('\uFEFF') && !content.startsWith('!Type:'))
        findings.push(violation('unreadable', path, 'not a CSV desktop writes (UTF-8 mark) nor a QIF account'));
    } else if (
      this.opts.may?.restore &&
      /\.ydevice$/.test(file) &&
      parent === 'devices' &&
      op === 'create' &&
      this.own &&
      dataFolder !== this.ownData &&
      this.restoredData === null
    ) {
      // Registering in the data folder a restore makes: a new letter there, the same device.
      findings.push(...checkDeviceFile(file, content, this.opts.shapes));
      const d = parseDevice(content);
      if (d.deviceGUID !== this.own.deviceGUID)
        findings.push(violation('outside-allowlist', path, `restoring as another device (${d.deviceGUID})`));
      else if ((await this.inner.list(parts.slice(0, -1).join('/'))).length > 0)
        findings.push(violation('outside-allowlist', path, 'a restore registers in a new, empty data folder'));
      else {
        this.restoredData = dataFolder;
        adopt = { deviceGUID: d.deviceGUID, shortDeviceId: d.shortDeviceId };
      }
    } else if (file === 'Budget.yfull' && this.opts.may?.restore) {
      if (
        op !== 'create' ||
        !this.own ||
        parent !== this.own.deviceGUID ||
        parts.slice(0, -2).join('/') !== this.restoredData
      )
        findings.push(
          violation(
            'outside-allowlist',
            path,
            "Budget.yfull only in this device's folder of the data folder it restored into",
          ),
        );
      else findings.push(...checkFullFile(file, content));
    } else if (file === 'Budget.ymeta' && this.opts.may?.restore) {
      let meta: Record<string, unknown> | null = null;
      try {
        meta = JSON.parse(content);
      } catch {
        findings.push(violation('unreadable', path, 'Budget.ymeta is not JSON'));
      }
      if (
        meta &&
        (op !== 'write' ||
          !this.restoredData ||
          `${parts.slice(0, -1).join('/')}/${meta.relativeDataFolderName}` !== this.restoredData)
      )
        findings.push(
          violation(
            'outside-allowlist',
            path,
            'Budget.ymeta may only point at the data folder this device restored into',
          ),
        );
      else if (meta) {
        const before = JSON.parse(await this.inner.read(path)) as Record<string, unknown>;
        for (const k of Object.keys(before))
          if (k !== 'relativeDataFolderName' && JSON.stringify(before[k]) !== JSON.stringify(meta[k]))
            findings.push(violation('envelope', path, `changes "${k}", which desktop keeps on a restore`));
      }
    } else if (file === 'Budget.yfull' && this.opts.may?.snapshot) {
      // Its own full file as it syncs. Desktop takes the file's knowledge at its word, so it must be the knowledge this
      // device has published up to: what its device file, written before it, says.
      const folder = path.slice(0, path.lastIndexOf('/'));
      const data = folder.slice(0, folder.lastIndexOf('/'));
      let registered: DeviceFile | undefined;
      try {
        registered = this.own?.shortDeviceId
          ? parseDevice(await this.inner.read(`${data}/devices/${this.own.shortDeviceId}.ydevice`))
          : undefined;
      } catch {
        // not registered there
      }
      if (!this.own || parent !== this.own.deviceGUID || registered?.deviceGUID !== this.own.deviceGUID)
        findings.push(
          violation(
            'outside-allowlist',
            path,
            "Budget.yfull only in this device's own folder, in the data folder it is registered in",
          ),
        );
      else {
        findings.push(...checkFullFile(file, content));
        let knowledge: unknown;
        try {
          knowledge = (JSON.parse(content) as { fileMetaData?: { currentKnowledge?: unknown } }).fileMetaData
            ?.currentKnowledge;
        } catch {
          // already reported by checkFullFile
        }
        if (knowledge !== registered.knowledge)
          findings.push(
            violation(
              'envelope',
              path,
              `says it holds ${JSON.stringify(knowledge)} while this device's file says it knows ${JSON.stringify(registered.knowledge)}: a full file is written only once everything is published`,
            ),
          );
      }
    } else if (/\.ydevice$/.test(file) && parent === 'devices') {
      findings.push(...checkDeviceFile(file, content, this.opts.shapes));
      let d: DeviceFile | undefined;
      try {
        d = parseDevice(content);
      } catch {
        // already reported by checkDeviceFile
      }
      if (d) {
        const own = this.own;
        let before: DeviceFile | undefined;
        if (own && d.deviceGUID !== own.deviceGUID)
          findings.push(
            violation(
              'outside-allowlist',
              path,
              `device file of another device (GUID ${d.deviceGUID}, this device is ${own.deviceGUID})`,
            ),
          );
        else if (own?.shortDeviceId && file !== `${own.shortDeviceId}.ydevice`)
          findings.push(
            violation(
              'outside-allowlist',
              path,
              `this device is ${own.shortDeviceId}, it may only write ${own.shortDeviceId}.ydevice`,
            ),
          );
        else if (!own && op !== 'create')
          findings.push(
            violation('outside-allowlist', path, 'replacing a device file before this device registered one'),
          );
        else if (op === 'write') {
          // Whoever is in the file now has to be this device, whatever the new content claims.
          try {
            before = parseDevice(await this.inner.read(path));
            if (before.deviceGUID !== d.deviceGUID)
              findings.push(
                violation('outside-allowlist', path, `would replace the device file of ${before.deviceGUID}`),
              );
          } catch {
            // nothing there yet; a plain write of a new file is fine
          }
        }
        if (this.opts.may?.snapshot && d.hasFullKnowledge) {
          // onAfterSave's order: the device file names a full file only once it is in the folder, holding just that.
          const data = path.slice(0, path.lastIndexOf('/devices/'));
          let held: unknown = null;
          try {
            held = (
              JSON.parse(await this.inner.read(`${data}/${d.deviceGUID}/Budget.yfull`)) as {
                fileMetaData?: { currentKnowledge?: unknown };
              }
            ).fileMetaData?.currentKnowledge;
          } catch {
            // no full file, or not one that can be read
          }
          if (held !== d.knowledgeInFullBudgetFile)
            findings.push(
              violation(
                'envelope',
                path,
                `names a full file holding ${JSON.stringify(d.knowledgeInFullBudgetFile)}; the one in its folder holds ${JSON.stringify(held)}`,
              ),
            );
        }
        if (
          d.highestDataVersionImported != null &&
          before?.highestDataVersionImported == null &&
          !this.readForeignDiff
        ) {
          findings.push(
            violation(
              'envelope',
              path,
              `claims highestDataVersionImported ${JSON.stringify(d.highestDataVersionImported)} without importing a diff; desktop sets it only on import (VOToSyncDiffBridge.as:375)`,
            ),
          );
        }
        if (!findings.some((f) => f.kind === 'outside-allowlist')) {
          adopt = { deviceGUID: d.deviceGUID, shortDeviceId: d.shortDeviceId };
          this.ownData = dataFolder;
        }
      }
    } else if (CLAIM_NAME.test(file)) {
      // Taking back one of Dollar Duty's own devices (src/engine/sync/adopt.ts). Desktop reads only .ydiff files from a
      // device's folder, so it never sees a claim.
      const devices = `${path.slice(0, path.lastIndexOf(`/${parent}/`))}/devices`;
      let taken: DeviceFile | undefined;
      for (const name of await this.inner.list(devices)) {
        try {
          const d = parseDevice(await this.inner.read(`${devices}/${name}`));
          if (d.deviceGUID === parent) taken = d;
        } catch {
          // not a device this claim is about
        }
      }
      if (op !== 'create') findings.push(violation('overwrite', path, 'claims are written once, create-only'));
      if (!taken)
        findings.push(violation('outside-allowlist', path, `a claim on ${parent}, which no device file names`));
      else if (!isDollarDutyDevice(taken))
        findings.push(
          violation(
            'outside-allowlist',
            path,
            `a claim on device ${taken.shortDeviceId}, which Dollar Duty did not write`,
          ),
        );
      else if (this.own && this.own.deviceGUID !== parent)
        findings.push(
          violation('outside-allowlist', path, `this device is ${this.own.deviceGUID}; it may not take another`),
        );
      else adopt = { deviceGUID: taken.deviceGUID, shortDeviceId: taken.shortDeviceId };
    } else if (/\.ydiff$/.test(file) && this.opts.may?.heal && op === 'create' && (await this.healing(path, content))) {
      // A diff put back exactly as an archive of this device's holds it (src/engine/sync/archive.ts restoreArchives).
    } else if (/\.ydiff$/.test(file)) {
      const own = this.own;
      if (op !== 'create')
        findings.push(violation('overwrite', path, 'diffs are written once, create-only; this replaces a file'));
      if (!own) findings.push(violation('outside-allowlist', path, 'a diff before this device registered'));
      else if (parent !== own.deviceGUID)
        findings.push(
          violation('outside-allowlist', path, `diff in folder ${parent}, this device's folder is ${own.deviceGUID}`),
        );
      findings.push(
        ...checkDiffFile(file, content, this.opts.shapes, {
          deviceGUID: own?.deviceGUID,
          shortDeviceId: own?.shortDeviceId,
        }),
      );
    } else {
      findings.push(
        violation(
          'outside-allowlist',
          path,
          "Dollar Duty may only write its own device file and its own diffs (never Budget.ymeta, Budget.yfull, settings or another device's files)",
        ),
      );
    }

    const hard = findings.filter((f) => f.severity === 'violation' || this.opts.unverified === 'fail');
    if (hard.length) throw new ProtocolViolation(hard);
    this.unverified.push(...findings);
    if (adopt) this.own = { ...this.own, ...adopt };
    this.writes.push({ op, path });
  }

  /** Distinct keys of everything the oracle could not judge so far. */
  unverifiedKeys(): string[] {
    return [...new Set(this.unverified.map((f) => f.key))].sort();
  }
}

/**
 * Compares a folder before and after a run (path → content): nothing may be removed, and nothing
 * may change or appear except this device's own device file and its diffs. Catches deletes and
 * edits that went around `ValidatingIO`.
 */
export function assertOnlyOwnFilesChanged(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  own: Own & { shortDeviceId: string },
  may: { snapshot?: boolean } = {},
) {
  const findings: Finding[] = [];
  const isOwn = (path: string) => {
    const parts = path.split('/');
    const mine = parts[parts.length - 2] === own.deviceGUID;
    return (
      path.endsWith(`/devices/${own.shortDeviceId}.ydevice`) ||
      (mine && (path.endsWith('.ydiff') || CLAIM_NAME.test(parts[parts.length - 1] ?? ''))) ||
      (mine && !!may.snapshot && parts[parts.length - 1] === 'Budget.yfull')
    );
  };
  for (const [path, content] of before) {
    if (!after.has(path)) findings.push(violation('outside-allowlist', path, 'was deleted'));
    else if (
      after.get(path) !== content &&
      !(isOwn(path) && (path.endsWith('.ydevice') || path.endsWith('/Budget.yfull')))
    )
      findings.push(violation('outside-allowlist', path, 'was changed'));
  }
  for (const path of after.keys())
    if (!before.has(path) && !isOwn(path))
      findings.push(violation('outside-allowlist', path, "was created and is not this device's"));
  if (findings.length) throw new ProtocolViolation(findings);
}
