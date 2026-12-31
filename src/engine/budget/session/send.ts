// Sends what waits in one budget. Before a diff goes up, the upload is written down on the phone (the log's
// flight). If the sync is cut off, the next one sees from the budget's knowledge whether it arrived, and sends nothing of
// it twice. The send runs under the sync lock, which the session holds; it writes only what the budget's files say.
import { apply, reapplyLost, settle } from '../changes';
import type { DeviceIdentity, PhoneRecord } from './journal';
import type { Receipt } from './types';
import {
  type BrowseIO,
  type Entity,
  exchange,
  join,
  listBackups,
  makeBackup,
  ReplacedError,
  SNAPSHOT_EVERY_MS,
} from '../../sync';

/** How far a sync is in reading the budget, as the load tells it (sync/load.ts LoadProgress): `from` is the full file's entities. */
export type ReadProgress =
  | { step: 'read' }
  | { step: 'changes'; done: number; total: number; from?: ReadonlyMap<string, Entity> };

/** How old the newest backup may be before a sync that sent something makes another, as desktop backs up as it saves. */
const BACKUP_EVERY = 3_600_000;

/** What the send needs from the session: the folder, the phone's records, this browser's devices, and the clock. */
export interface SendPorts {
  folder: BrowseIO;
  read(at: string): PhoneRecord;
  write(at: string, rec: PhoneRecord): void;
  devices: DeviceIdentity;
  snapshot(at: string, entities: Entity[]): Promise<void>;
  clock(): number;
  deviceName(): string;
  /** Asks the browser to keep the storage, when the phone holds work. */
  keepIfWork(): void;
  /** Keeps what the send learned of the budget, when it is the open one. */
  keep(at: string, now: number, entities: Map<string, Entity>): void;
  /** Whether this browser keeps a full file of its own in the folder (Env.fullFiles). */
  fullFiles(): boolean;
  /** Whether a new device registers as a digit (Env.digitIds). */
  digitIds(): boolean;
  /** Whether it then deletes the old diffs that file lets go (Env.cleanUpDiffs). */
  cleanUpDiffs(): boolean;
  /** Told how far the sync is in reading the budget; it changes nothing of the sync. */
  progress?(at: string, progress: ReadProgress): void;
}

/** How often a browser cleans up old diffs: desktop does on each load; the thresholds change slowly, so once a day is plenty. */
const CLEANUP_EVERY = 86_400_000;

/** Whether this sync, which writes the full file, also cleans up: once a day, and again at once after a clock set back. */
function cleanupDue(rec: PhoneRecord, now: number): boolean {
  const at = rec.fullFile?.cleanedAt;
  return at == null || now - at >= CLEANUP_EVERY || now < at;
}

/**
 * What a sync does about this browser's own full file, when it keeps one. First a backup of the budget as the sync
 * found it, so there is one from before YNAB 4 ever loads from Dollar Duty's file; then, in a later sync, the full file,
 * and again once desktop's ten minutes have passed.
 */
function fullFileStep(rec: PhoneRecord, now: number): 'backup' | 'write' | null {
  const f = rec.fullFile;
  if (!f?.backedUpAt) return 'backup';
  // A clock set back is no reason to wait.
  return f.writtenAt == null || now - f.writtenAt >= SNAPSHOT_EVERY_MS || now < f.writtenAt ? 'write' : null;
}

/**
 * Sends what waits, again while changes made meanwhile wait too (at most five rounds). Returns what to tell the person,
 * and whether everything that waited was sent. `stillSignedIn` throws when the person signed out meanwhile.
 */
export async function send(
  at: string,
  stillSignedIn: () => void,
  ports: SendPorts,
): Promise<{ receipts: Receipt[]; drained: boolean; sent: Sent | null }> {
  const { read, write, devices } = ports;
  const refused = { undo: 0, redo: 0, save: 0 };
  const told: Receipt[] = [];
  const lost = new Set<string>();
  const reapplied = new Set<string>();
  const knownLosses = new Set(read(at).toldLosses);
  let drained = false;
  let sent: Sent | null = null;
  for (let round = 0; round < 5; round++) {
    const me = {
      deviceGUID: devices.deviceGUID(at),
      newDeviceGUID: devices.joining(at),
      friendlyName: ports.deviceName(),
      ask: devices.asks(at),
      claim: devices.claim(at),
      reached: devices.reached(at),
    };
    // Once per sync, in its first round: a later round only sends what was entered meanwhile.
    const full = round === 0 && ports.fullFiles() ? fullFileStep(read(at), ports.clock()) : null;
    const clean = full === 'write' && ports.cleanUpDiffs() && cleanupDue(read(at), ports.clock());
    let result: Awaited<ReturnType<typeof exchange<void>>>;
    try {
      result = await exchange(
        ports.folder,
        at,
        me,
        async (edit, device) => {
          stillSignedIn();
          const { flight } = read(at).log;
          // Only this device's own counter says whether its upload arrived. After desktop moved the budget to a new data
          // folder this browser is another device, and its old letter may be someone else's: send it again.
          const sameDevice =
            flight &&
            (flight.deviceGUID === undefined
              ? flight.device === device.shortDeviceId
              : flight.deviceGUID === device.deviceGUID);
          // Counters the load itself spent settling conflicts are not the upload's: leave them out.
          const arrived = flight && sameDevice && edit.uploadArrived(flight);
          // The steps that arrived leave the log below, so the screens need the budget that holds them, whatever becomes of
          // this sync. A copy: applying the steps still waiting changes the entities it was read into.
          const holding = arrived ? structuredClone(edit.entities) : null;
          if (holding) {
            await ports.snapshot(at, [...holding.values()]).catch(() => undefined);
            stillSignedIn();
          }
          // Read again: a change can be made while the snapshot is kept.
          const rec = read(at);
          const now = ports.clock();
          const log = arrived ? settle(rec.log, now) : { ...rec.log, flight: null };
          const outcomes = apply(edit, log);
          write(at, {
            ...rec,
            log: {
              ...log,
              flight: { device: edit.device, deviceGUID: device.deviceGUID, counter: edit.ownCounter(), outcomes },
            },
            ...(holding && { lastSyncAt: now }),
          });
          if (holding) ports.keep(at, now, holding);
        },
        ports.clock,
        {
          snapshot: full === 'write',
          digitIds: ports.digitIds(),
          onProgress: (p) => ports.progress?.(at, p),
          ...(clean && { cleanup: { now: ports.clock() } }),
        },
      );
    } catch (e) {
      // Another browser took this device back (sync/adopt.ts) before this one wrote anything: become a new device, and
      // what waits goes up from it (its flight names the old device, so it is sent again).
      if (!(e instanceof ReplacedError)) throw e;
      devices.replaced(at);
      continue;
    }
    if (result.published) sent = result;
    for (const { stamp } of result.lost) lost.add(stamp);
    // Which device this browser is, and how far it got (I4), stay known after signing out (E2).
    devices.remember(at, result.device, result.claim, result.reached);
    await ports.snapshot(at, [...result.entities.values()]).catch(() => undefined);
    // The backup that comes before the first full file. One that fails is tried again by the next sync; no full file until then.
    const backedUp =
      full === 'backup' &&
      (await makeBackup(
        ports.folder,
        at,
        result.device,
        result.entities,
        result.knowledge,
        new Date(ports.clock()),
      ).then(
        () => true,
        () => false,
      ));

    stillSignedIn();
    const rec = read(at);
    // biome-ignore lint/style/noNonNullAssertion: this sync set the flight before uploading, under the sync lock
    const { outcomes } = rec.log.flight!;
    const flown = rec.log.steps.slice(0, outcomes.length);
    const aside = flown.filter((_, i) => typeof outcomes[i] === 'object').map((s) => s.act);
    flown.forEach((s, i) => {
      const o = outcomes[i];
      if (o === 'refused') refused[s.dir === 'do' ? 'save' : s.dir] += 1;
      const label = rec.log.acts.find((a) => a.id === s.act)?.label || 'a change';
      if (typeof o === 'object' && !rec.told.includes(s.act)) told.push({ kind: 'not-sent', label, reason: o.aside });
    });
    const now = ports.clock();
    // A schedule edit that lost to desktop's version goes again, on top of it, in the next round.
    const fresh = result.lost.filter((l) => !knownLosses.has(l.stamp) && !reapplied.has(l.stamp));
    const again = reapplyLost(settle(rec.log, now), fresh, result.entities, now);
    for (const stamp of again.reapplied) reapplied.add(stamp);
    const log = again.log;
    // A full file that failed is tried again by the next sync; one written, already there or not to be written, in ten minutes.
    // A clean-up that ran is not run again for a day; one skipped is tried again with the next full file.
    const cleanedAt = result.cleanup && 'deleted' in result.cleanup ? now : (rec.fullFile?.cleanedAt ?? null);
    const fullFile = backedUp
      ? { backedUpAt: now, writtenAt: null, cleanedAt }
      : full === 'write' && result.snapshot && !(typeof result.snapshot === 'object' && 'failed' in result.snapshot)
        ? { backedUpAt: rec.fullFile?.backedUpAt ?? now, writtenAt: now, cleanedAt }
        : rec.fullFile;
    write(at, { ...rec, log, told: aside, lastSyncAt: now, devices: result.devices, ...(fullFile && { fullFile }) });
    ports.keepIfWork();
    ports.keep(at, now, result.entities);
    if (log.steps.length <= aside.length) {
      drained = true;
      break;
    }
  }
  const fresh = [...lost].filter((s) => !knownLosses.has(s));
  if (fresh.length) write(at, { ...read(at), toldLosses: [...knownLosses, ...fresh] });
  const conflicts = (['undo', 'redo', 'save'] as const)
    .filter((verb) => refused[verb] > 0)
    .map((verb): Receipt => ({ kind: 'desktop-changed', verb, count: refused[verb] }));
  const kept = fresh.filter((s) => !reapplied.has(s));
  const losses = [
    ...(kept.length ? [{ kind: 'change-lost' as const, count: kept.length }] : []),
    ...(reapplied.size ? [{ kind: 'change-reapplied' as const, count: reapplied.size }] : []),
  ];
  return { receipts: [...losses, ...conflicts, ...told], drained, sent };
}

/** The budget as a sync that published left it: what a backup of it holds. */
export interface Sent {
  device: { shortDeviceId: string; deviceGUID: string };
  entities: Map<string, Entity>;
  knowledge: string;
}

/**
 * A backup of the budget as a sync left it, when the newest one in the folder is over an hour old. Like desktop's, it
 * is best effort: a backup that fails to write costs nothing the sync did. Run under the sync lock, after the sync.
 */
export async function backUp(folder: BrowseIO, at: string, sent: Sent, now: number): Promise<void> {
  try {
    // A budget renamed or deleted since the sync is not there: a backup written to its old path would make a folder of it again.
    await folder.read(join(at, 'Budget.ymeta'));
    const newest = (await listBackups(folder, at))[0];
    if (newest && now - newest.time.getTime() < BACKUP_EVERY) return;
    await makeBackup(folder, at, sent.device, sent.entities, sent.knowledge, new Date(now));
  } catch {
    // the next sync that sends something tries again
  }
}
