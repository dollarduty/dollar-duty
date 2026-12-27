// File names and file contents of a YNAB 4 budget folder, as desktop reads and writes them.

import type { Entity } from './model';
import { formatStamp, formatVV, get, join, parseStamp, parseVV, type VV } from './vv';

export const DIFF_EXT = '.ydiff';

/**
 * A diff's file name: "<full start vector>_<writer's own element of the end>".
 * Only the writer's element of the end vector is in the name; a reader rebuilds the rest from the start.
 */
export function diffFileName(start: VV, end: VV, device: string): string {
  return `${formatVV(start)}_${formatStamp({ device, counter: get(end, device) })}${DIFF_EXT}`;
}

export interface DiffName {
  start: Map<string, number>;
  /** start joined with the writer's element. */
  end: Map<string, number>;
  device: string;
}

/**
 * Parses a diff file name the way desktop does: split on '_' into exactly two parts (desktop keeps
 * the extension on the second part and its lenient parseInt ignores it). Returns null where desktop
 * would throw and skip the file.
 */
export function parseDiffFileName(name: string): DiffName | null {
  if (!name.toLowerCase().endsWith(DIFF_EXT)) return null;
  const parts = name.split('_');
  if (parts.length !== 2) return null;
  try {
    const start = parseVV(parts[0]);
    const endStamp = parseStamp(parts[1]);
    if (!start) return null;
    const end = join(start, new Map([[endStamp.device, endStamp.counter]]));
    return { start, end, device: endStamp.device };
  } catch {
    return null;
  }
}

export interface SyncDiff {
  dataVersion: string | null;
  shortDeviceId: string;
  deviceGUID: string;
  startVersion: Map<string, number>;
  endVersion: Map<string, number>;
  publishTime?: string | null;
  items: Entity[];
  /** Fields of the file this code does not model (e.g. budgetDataGUID, formatVersion). */
  extra: Record<string, unknown>;
}

/** Reads a .ydiff. Throws on anything desktop could not read (bad JSON, missing versions, item without entityId). */
export function parseDiff(text: string): SyncDiff {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const startVersion = parseVV(raw.startVersion as string);
  const endVersion = parseVV(raw.endVersion as string);
  if (!startVersion || !endVersion) throw new Error('Diff without startVersion/endVersion');
  const items = raw.items;
  if (!Array.isArray(items)) throw new Error('Diff without items');
  for (const it of items as Entity[]) if (!it?.entityId) throw new Error('Expected an entity ID');
  const {
    dataVersion,
    shortDeviceId,
    deviceGUID,
    publishTime,
    startVersion: _s,
    endVersion: _e,
    items: _i,
    ...extra
  } = raw;
  return {
    dataVersion: (dataVersion as string) ?? null,
    shortDeviceId: shortDeviceId as string,
    deviceGUID: deviceGUID as string,
    startVersion,
    endVersion,
    publishTime: (publishTime as string) ?? null,
    items: items as Entity[],
    extra,
  };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A date as desktop puts it in a diff's
 * publishTime: "Sun Oct 18 16:58:44 GMT+0530 2026".
 * JavaScript's own toString() puts the year before the time and adds a zone name.
 */
export function as3DateString(d: Date): string {
  const off = -d.getTimezoneOffset();
  const zone = `GMT${off < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(off) / 60))}${pad(Math.abs(off) % 60)}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()} ${time} ${zone} ${d.getFullYear()}`;
}

/** A diff as desktop writes it; `at` is when it is published, which desktop stamps as publishTime. */
export function serializeDiff(d: SyncDiff, at: number): string {
  return JSON.stringify(
    {
      formatVersion: null,
      dataVersion: d.dataVersion,
      shortDeviceId: d.shortDeviceId,
      deviceGUID: d.deviceGUID,
      budgetDataGUID: null,
      startVersion: formatVV(d.startVersion),
      endVersion: formatVV(d.endVersion),
      publishTime: d.publishTime ?? as3DateString(new Date(at)),
      items: d.items,
    },
    null,
    2,
  );
}

/** A .ydevice file (format 1.2). */
export interface DeviceFile {
  formatVersion: string;
  deviceGUID: string;
  shortDeviceId: string;
  YNABVersion?: string | null;
  /** Set only by this app (client.ts). */
  clientId?: string;
  deviceType?: string | null;
  friendlyName?: string | null;
  hasFullKnowledge: boolean;
  knowledge: string | null;
  knowledgeInFullBudgetFile: string | null;
  lastDataVersionFullyKnown: string | null;
  highestDataVersionImported: string | null;
  [key: string]: unknown;
}

export const DEVICE_FORMAT_VERSION = '1.2';

/** Throws where desktop can't read the file, or its format is newer. */
export function parseDevice(text: string): DeviceFile {
  const d = JSON.parse(text) as DeviceFile;
  if (!d.formatVersion) throw new Error('The device file has no format version');
  if (compareVersionStrings(d.formatVersion, DEVICE_FORMAT_VERSION) > 0)
    throw new Error(`Device format version too high: ${d.formatVersion}`);
  if (d.deviceGUID == null) throw new Error('The device file has no device GUID');
  if (d.shortDeviceId == null) throw new Error('The device file has no short device id');
  // Format < 1.2 had no knowledgeInFullBudgetFile; it was implied by hasFullKnowledge.
  if (compareVersionStrings(d.formatVersion, '1.2') < 0 && d.hasFullKnowledge)
    d.knowledgeInFullBudgetFile = d.knowledge;
  return d;
}

function compareVersionStrings(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export interface BudgetMeta {
  formatVersion?: string;
  relativeDataFolderName: string;
  [key: string]: unknown;
}

export function parseMeta(text: string): BudgetMeta {
  const m = JSON.parse(text) as BudgetMeta;
  if (!m.relativeDataFolderName) throw new Error('Budget.ymeta has no relativeDataFolderName');
  return m;
}
