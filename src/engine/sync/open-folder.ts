// Reading a folder without being a device of it.

import { type Entity, parseFull, type Snapshot } from './model';
import { Knowledge } from './vv';
import type { SyncIO } from './io';
import { readFolder } from './folder-state';
import { BrokenDiffChainError, loadReplica } from './load';
import { type DeviceKind, kindOf } from './letters';

/** A device of the budget, as its device file describes it. */
export interface FolderDevice {
  letter: string;
  guid: string;
  name: string;
  /** What the device says it runs: "Dollar Duty", "Desktop version: YNAB 4 v4.3.855 …", "iOS 3.4.3 (263)". */
  version: string;
  kind: DeviceKind;
  /** Everything the device has seen; null when its file holds none. */
  knowledge: Knowledge | null;
  /** What the device's own Budget.yfull holds, if it keeps one. */
  snapshot: Knowledge | null;
}

/** A budget folder as one reader loads it. */
export interface Opened {
  /** False when YNAB 4 desktop would refuse to open the folder (only `as: 'desktop'`); `why` says why, and nothing is loaded. */
  opens: boolean;
  why: string;
  entities: ReadonlyMap<string, Entity>;
  /** Which lists of separate children are [] or null while empty (Replica.childless), for writing a full file of this. */
  childless: ReadonlyMap<string, boolean>;
  knowledge: Knowledge;
  /** The budget's data folder: each device keeps its files in it, in a folder named by its GUID. */
  dataPath: string;
  devices: FolderDevice[];
  /** The device whose Budget.yfull the load started from; '(given)' when started from `from`. */
  snapshotDevice: string;
  diffsImported: number;
  /** Diffs it could not take in: their chain is broken in this folder, or (`as: 'phone'`) they can't be read yet. */
  cantImport: string[];
  unreadableDiffs: string[];
  conflicts: number;
}

/**
 * What a reader loads from a budget folder, without writing to it: YNAB 4 desktop (`as: 'desktop'`, which refuses
 * a broken folder) or this app (`as: 'phone'`, which takes what it can and leaves the rest for later). `from`
 * starts from a given snapshot instead of the best one in the folder, and `upTo` takes in only the diffs it covers,
 * to replay history up to a point. This is the load every exchange starts with.
 */
export async function openFolder(
  io: SyncIO,
  budgetPath: string,
  opts: { as: 'desktop' | 'phone'; from?: Read; upTo?: Knowledge },
): Promise<Opened> {
  const state = await readFolder(io, budgetPath);
  const devices = state.devices.map(({ device: d }) => ({
    letter: d.shortDeviceId,
    guid: d.deviceGUID,
    name: d.friendlyName ?? '',
    version: d.YNABVersion ?? '',
    kind: kindOf(d),
    knowledge: Knowledge.parse(d.knowledge),
    snapshot: Knowledge.parse(d.knowledgeInFullBudgetFile),
  }));
  const from: Snapshot | undefined = opts.from && {
    knowledge: opts.from.knowledge?.toString() ?? null,
    dataVersion: null,
    budgetMetaData: null,
    entities: new Map(opts.from.entities),
    extraRoot: {},
    childless: new Map(opts.from.childless),
  };
  try {
    const { replica, report } = await loadReplica(io, state, {
      device: '?',
      mode: opts.as === 'desktop' ? 'desktop' : 'resilient',
      upTo: opts.upTo?.counters,
      snapshot: from,
    });
    return {
      opens: true,
      why: '',
      entities: replica.entities,
      childless: replica.childless,
      knowledge: Knowledge.of(replica.knowledge),
      dataPath: state.dataPath,
      devices,
      snapshotDevice: report.snapshotDevice,
      diffsImported: report.diffsImported,
      cantImport: report.cantImport,
      unreadableDiffs: report.unreadableDiffs.map((u) => u.file),
      conflicts: report.import?.conflicts.length ?? 0,
    };
  } catch (e) {
    if (opts.as !== 'desktop') throw e;
    return {
      opens: false,
      why: e instanceof Error ? e.message : String(e),
      entities: new Map(),
      childless: new Map(),
      knowledge: Knowledge.of(new Map()),
      dataPath: state.dataPath,
      devices,
      snapshotDevice: '',
      diffsImported: 0,
      cantImport: e instanceof BrokenDiffChainError ? e.files : [],
      unreadableDiffs: [],
      conflicts: 0,
    };
  }
}

/** A budget's entities and what they include, as one Budget.yfull (or the .ynab4 file inside a .y4backup) holds them. */
export interface Read {
  entities: ReadonlyMap<string, Entity>;
  knowledge: Knowledge | null;
  /** Which lists of separate children were [] or null with nothing in them (Snapshot.childless). */
  childless?: ReadonlyMap<string, boolean>;
}

/** Reads a Budget.yfull, or the .ynab4 file inside a .y4backup. */
export function readSnapshot(text: string): Read {
  const snap = parseFull(text);
  return { entities: snap.entities, knowledge: Knowledge.parse(snap.knowledge), childless: snap.childless };
}
