// YNAB's Recent Moves: money assigned to categories or moved between them, by every device of the budget, read from the
// diffs in its folder. Read-only: the folder is listed and read, never written.
//
// A diff holds each changed category budget's new amount, not what it was before. The amount before is taken only where
// it can be proven: the version the writing device had in front of it must be one this folder still holds, and every
// other version that device knew of must be older than it. Anything less and the move says only what the amount was set
// to. Two opposite changes of the same size in one diff, in the same month, are one move from one category to the other.

import { type Entity, parseFull } from '../../sync/model';
import { parseDiff, type SyncDiff } from '../../sync/formats';
import { type DiffRef, listDiffs, readFolder, snapshotCandidates } from '../../sync/folder-state';
import { planImport, type PlanInput } from '../../sync/replica';
import { dominates, meet, parseStamp, parseVV, type VV } from '../../sync/vv';
import { join, StoreFailure, type SyncIO } from '../../sync/io';
import { monthOfCategoryBudget } from '../../core/schema';

export type Move =
  | (MoveBase & {
      kind: 'moved';
      /** Where the money came from. */
      from: string;
      /** Moved, more than 0. */
      amount: number;
    })
  /** A change whose amount before is known: `amount` is after − before, below 0 when money was taken out. */
  | (MoveBase & { kind: 'assigned'; amount: number; before: number; after: number })
  /** A change whose amount before can't be proven from the folder: only what it was set to. */
  | (MoveBase & { kind: 'set'; after: number });

interface MoveBase {
  /** The diff file and the item's place in it. */
  id: string;
  /** When the diff was published (its publishTime); null when it gives none that can be read. */
  at: number | null;
  /** The writing device's letter and its name (friendlyName, '' when it has none). */
  device: string;
  deviceName: string;
  /** yyyy-mm */
  month: string;
  /** The category the money went to (moved), or whose amount changed. */
  categoryId: string;
}

export interface RecentMoves {
  /** Newest first. */
  moves: Move[];
  /** Diff files that could not be read; their moves are missing. */
  unreadable: number;
  /** No snapshot could be read: amounts before are known only from diffs. */
  noSnapshot: boolean;
}

/** What the next read can reuse: diffs never change once written, a snapshot only when its device writes a new one. */
export interface MovesCache {
  diffs: Map<string, SyncDiff>;
  snapshot?: { key: string; base: Base | null };
}

export const newMovesCache = (): MovesCache => ({ diffs: new Map() });

/** The snapshot's category budgets, and what it knew. */
interface Base {
  knowledge: VV;
  mcb: Map<string, Entity>;
}

/** One version of a category budget: who wrote it (`covers`), and what its writer knew when writing it (`knows`, null when not known). */
interface Version {
  covers: VV;
  knows: VV | null;
  entity: Entity | null;
}

const READS_AT_ONCE = 8;

/**
 * The budget at `budgetPath`'s Recent Moves, from every diff in its folder. `digits` is the currency's decimal places:
 * amounts are counted in whole minor units, as the budget's math counts them.
 */
export async function recentMoves(
  io: SyncIO,
  budgetPath: string,
  digits: number,
  cache: MovesCache = newMovesCache(),
): Promise<RecentMoves> {
  const state = await readFolder(io, budgetPath);
  const names = new Map(state.devices.map(({ device: d }) => [d.shortDeviceId, d.friendlyName ?? '']));
  const listed = await listDiffs(io, state);
  const read = await readAll(io, listed, cache);
  const base = await readBase(io, state, cache);
  return movesOf(read.diffs, base, names, digits, read.unreadable);
}

async function readAll(io: SyncIO, listed: PlanInput<DiffRef>[], cache: MovesCache) {
  const diffs: { input: PlanInput<DiffRef>; diff: SyncDiff }[] = [];
  let unreadable = 0;
  const got = new Array<SyncDiff | null>(listed.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < listed.length) {
      const i = next++;
      const { path } = listed[i].ref;
      const known = cache.diffs.get(path);
      if (known) {
        got[i] = known;
        continue;
      }
      try {
        const d = parseDiff(await io.read(path));
        cache.diffs.set(path, d);
        got[i] = d;
      } catch (e) {
        if (e instanceof StoreFailure) throw e;
        // Half-written or broken: left out, and read again next time.
      }
    }
  };
  await Promise.all(Array.from({ length: READS_AT_ONCE }, worker));
  for (let i = 0; i < listed.length; i++) {
    const d = got[i];
    if (d) diffs.push({ input: listed[i], diff: d });
    else unreadable++;
  }
  return { diffs, unreadable };
}

async function readBase(
  io: SyncIO,
  state: Awaited<ReturnType<typeof readFolder>>,
  cache: MovesCache,
): Promise<Base | null> {
  for (const d of snapshotCandidates(state.devices.map((x) => x.device))) {
    const key = `${d.deviceGUID} ${d.knowledgeInFullBudgetFile}`;
    if (cache.snapshot?.key === key) return cache.snapshot.base;
    try {
      const snap = parseFull(await io.read(join(state.dataPath, d.deviceGUID, 'Budget.yfull')));
      const knowledge = parseVV(snap.knowledge);
      if (!knowledge) continue;
      const mcb = new Map<string, Entity>();
      for (const e of snap.entities.values()) if (e.entityType === 'monthlyCategoryBudget') mcb.set(e.entityId, e);
      const base = { knowledge, mcb };
      cache.snapshot = { key, base };
      return base;
    } catch (e) {
      if (e instanceof StoreFailure) throw e;
    }
  }
  return null;
}

const leq = (a: VV, b: VV) => dominates(b, a);

/** The moves in `diffs`, against the snapshot `base`. Exported for tests. */
export function movesOf(
  diffs: { input: PlanInput<DiffRef>; diff: SyncDiff }[],
  base: Base | null,
  names: Map<string, string>,
  digits: number,
  unreadable = 0,
): RecentMoves {
  const scale = 10 ** digits;
  const minor = (x: unknown): number | null =>
    typeof x === 'number' && Number.isFinite(x) ? Math.round(x * scale) : null;

  // Every version of every category budget the diffs hold. A version is the writer's own when its letter is the diff's;
  // one passed on in another device's diff says nothing of what its writer knew.
  const versions = new Map<string, Map<string, Version>>();
  for (const { diff } of diffs) {
    for (const item of diff.items) {
      if (item.entityType !== 'monthlyCategoryBudget') continue;
      const stamp = stampOf(item);
      if (!stamp) continue;
      const own = stamp.device === diff.shortDeviceId;
      const byStamp = versions.get(item.entityId) ?? new Map<string, Version>();
      versions.set(item.entityId, byStamp);
      const key = `${stamp.device}-${stamp.counter}`;
      if (byStamp.get(key)?.knows && !own) continue;
      byStamp.set(key, {
        covers: new Map([[stamp.device, stamp.counter]]),
        knows: own ? diff.startVersion : null,
        entity: item,
      });
    }
  }

  // Which versions could be missing from the folder: for each device, the counters below the run of its diffs that
  // reaches its newest (lo), and those past its newest diff (above hi). A device with no diffs here: all of them.
  const lo = new Map<string, number>();
  const hi = new Map<string, number>();
  const byDevice = new Map<string, { start: number; end: number }[]>();
  for (const { diff } of diffs) {
    const d = diff.shortDeviceId;
    const list = byDevice.get(d) ?? [];
    byDevice.set(d, list);
    list.push({ start: diff.startVersion.get(d) ?? 0, end: diff.endVersion.get(d) ?? 0 });
  }
  for (const [d, list] of byDevice) {
    const top = Math.max(...list.map((x) => x.end));
    let cur = top;
    for (;;) {
      const below = list.find((x) => x.end === cur && x.start < cur);
      if (!below) break;
      cur = below.start;
    }
    lo.set(d, cur);
    hi.set(d, top);
  }

  /** The version the writer of `diff` had of `entityId` before it, if it can be proven; undefined when not. */
  function before(diff: SyncDiff, entityId: string, own: string): { entity: Entity | null } | undefined {
    const start = diff.startVersion;
    const known: Version[] = [];
    const baseKnown = base && leq(base.knowledge, start);
    for (const [key, v] of versions.get(entityId) ?? []) {
      if (key === own || !leq(v.covers, start)) continue;
      if (baseKnown && leq(v.covers, base.knowledge)) continue; // the snapshot has it, or what replaced it
      known.push(v);
    }
    if (baseKnown)
      known.push({ covers: base.knowledge, knows: base.knowledge, entity: base.mcb.get(entityId) ?? null });
    const last = known.find((m) => m.knows && known.every((v) => v === m || leq(v.covers, m.knows as VV)));
    if (!last?.knows) return undefined;
    // A version the folder no longer holds could be newer than `last`, unless its writer (or the snapshot) knew it.
    for (const [d, n] of start) {
      const need = n > (hi.get(d) ?? 0) ? n : Math.min(lo.get(d) ?? 0, n);
      if ((last.knows.get(d) ?? 0) < need) return undefined;
    }
    return { entity: last.entity };
  }

  const ordered = replayOrder(diffs);
  const moves: (Move & { seq: number; i: number })[] = [];
  ordered.forEach(({ input, diff }, seq) => {
    const at = publishedAt(diff.publishTime);
    const common = { at, device: diff.shortDeviceId, deviceName: names.get(diff.shortDeviceId) ?? '' };
    const ups: { i: number; month: string; categoryId: string; delta: number; before: number; after: number }[] = [];
    const downs: typeof ups = [];
    const out: (Move & { seq: number; i: number })[] = [];
    diff.items.forEach((item, i) => {
      if (item.entityType !== 'monthlyCategoryBudget' || item.isTombstone) return;
      const stamp = stampOf(item);
      const month = monthOfCategoryBudget(item.entityId);
      const categoryId = typeof item.categoryId === 'string' ? item.categoryId : null;
      const after = minor(item.budgeted);
      if (!stamp || stamp.device !== diff.shortDeviceId || !month || !categoryId || after === null) return;
      const id = `${input.ref.file}#${i}`;
      const was = before(diff, item.entityId, `${stamp.device}-${stamp.counter}`);
      const prior =
        was === undefined
          ? undefined
          : was.entity === null
            ? 0
            : was.entity.isTombstone
              ? undefined
              : minor(was.entity.budgeted ?? 0);
      if (prior === undefined || prior === null) {
        out.push({ ...common, id, month, categoryId, kind: 'set', after: after / scale, seq, i });
        return;
      }
      if (prior === after) return;
      const row = { i, month, categoryId, delta: after - prior, before: prior, after };
      (row.delta > 0 ? ups : downs).push(row);
    });
    for (const down of downs) {
      const up = ups.find((u) => u.month === down.month && u.delta === -down.delta);
      if (up) {
        ups.splice(ups.indexOf(up), 1);
        out.push({
          ...common,
          id: `${input.ref.file}#${down.i}+${up.i}`,
          month: up.month,
          categoryId: up.categoryId,
          kind: 'moved',
          from: down.categoryId,
          amount: up.delta / scale,
          seq,
          i: Math.min(up.i, down.i),
        });
      } else out.push(assigned(down));
    }
    for (const up of ups) out.push(assigned(up));
    moves.push(...out);

    function assigned(r: (typeof ups)[number]): Move & { seq: number; i: number } {
      return {
        ...common,
        id: `${input.ref.file}#${r.i}`,
        month: r.month,
        categoryId: r.categoryId,
        kind: 'assigned',
        amount: r.delta / scale,
        before: r.before / scale,
        after: r.after / scale,
        seq,
        i: r.i,
      };
    }
  });
  // Newest first: by when published, and where that is the same or unknown, later in the replay first, and within a
  // diff, later in it first.
  moves.sort(
    (a, b) => (b.at ?? Number.NEGATIVE_INFINITY) - (a.at ?? Number.NEGATIVE_INFINITY) || b.seq - a.seq || b.i - a.i,
  );
  return { moves: moves.map(({ seq: _, i: __, ...m }) => m), unreadable, noSnapshot: !base };
}

/** The diffs in an order each could have been taken in: every diff after the ones it builds on. The rest after, as listed. */
function replayOrder<T extends { input: PlanInput<DiffRef> }>(diffs: T[]): T[] {
  if (!diffs.length) return [];
  const from = diffs.map((d) => d.input.name.start).reduce((a, b) => meet(a, b));
  const plan = planImport(
    from,
    diffs.map((d) => ({ name: d.input.name, ref: d })),
  );
  const order = [...plan.alreadyKnown, ...plan.canImport, ...plan.cantImport].map((c) => c.ref);
  return order;
}

function stampOf(e: Entity): { device: string; counter: number } | null {
  try {
    return typeof e.entityVersion === 'string' ? parseStamp(e.entityVersion) : null;
  } catch {
    return null;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A diff's publishTime as a time: desktop writes "Sun Oct 18 16:58:44 GMT+0530 2026"
 * (formats.ts as3DateString). Anything else is read only if it is an ISO time; otherwise null.
 */
export function publishedAt(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /^\w{3} (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) GMT([+-])(\d{2})(\d{2}) (\d{4})$/.exec(text.trim());
  if (m) {
    const month = MONTHS.indexOf(m[1]);
    if (month < 0) return null;
    const offset = (m[6] === '-' ? -1 : 1) * (Number(m[7]) * 60 + Number(m[8]));
    return Date.UTC(Number(m[9]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])) - offset * 60_000;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const t = Date.parse(text);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}
