// Loading the budget into a replica: from the snapshot, through the diffs in order, with the next diffs fetched ahead.

import { type DiffName, parseDiff, type SyncDiff } from './formats';
import { parseFull, serializeFull, type Entity, type Snapshot } from './model';
import { compareFullFiles } from './full-compare';
import { type ImportReport, planImport, type PlanInput, Replica } from './replica';
import { formatVV, parseVV, type VV } from './vv';
import { join, StoreFailure, type SyncIO } from './io';
import { type DiffRef, type FolderState, listDiffs, snapshotCandidates } from './folder-state';

/** How many diff downloads are in flight at once. */
export const DIFF_READ_CONCURRENCY = 8;

type Fetched = { ok: true; text: string } | { ok: false; error: unknown };

/**
 * Reads files ahead of the import, at most `limit` at a time, starting in the order asked. A read happens once per
 * ref however often it is asked for; what failed is handed over when its turn in the import comes, not before.
 */
class Prefetcher<T> {
  private cache = new Map<T, Promise<Fetched>>();
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(
    private readFile: (ref: T) => Promise<string> | string,
    private limit = DIFF_READ_CONCURRENCY,
  ) {}

  /** Begins reading; `get` hands each one over. A read that fails is its answer (Fetched), so none is left unheard. */
  start(refs: T[]) {
    for (const ref of refs) void this.get(ref);
  }

  get(ref: T): Promise<Fetched> {
    let p = this.cache.get(ref);
    if (!p) {
      p = new Promise<Fetched>((resolve) => {
        this.queue.push(async () => {
          this.active++;
          try {
            resolve({ ok: true, text: await this.readFile(ref) });
          } catch (error) {
            resolve({ ok: false, error });
          } finally {
            this.active--;
            this.pump();
          }
        });
      });
      this.cache.set(ref, p);
      this.pump();
    }
    return p;
  }

  /** No read that has not begun will. */
  stop() {
    this.queue.length = 0;
  }

  private pump() {
    while (this.active < this.limit) {
      const job = this.queue.shift();
      if (!job) break;
      void job();
    }
  }
}

export interface LoadReport {
  snapshotDevice: string;
  snapshotKnowledge: string;
  /** The data version the snapshot says it holds (fileMetaData.budgetDataVersion). */
  snapshotDataVersion: string | null;
  /** Root keys of the snapshot this code does not model: a full file written from this replica would lack them. */
  snapshotRootKeys: string[];
  /**
   * With `checkRewrite`: where the full file the load started from, written again from what was read of it
   * (serializeFull), differs from the file as it was (compareFullFiles); [] when it is the same file. Null when not checked.
   */
  snapshotRewrite: string[] | null;
  attempts: { device: string; error: string }[];
  diffsImported: number;
  cantImport: string[];
  unreadableDiffs: { file: string; error: string }[];
  import: ImportReport | null;
  finalKnowledge: string;
}

/**
 * The budget's own files are broken: every full file was downloaded and none is valid JSON, and every device file was
 * read. Only this offers the budget's latest backup (desktop's load error); a store that failed, a file still on its way,
 * or a fault in this app's own reading is no reason to roll a budget back.
 */
export class UnreadableBudgetError extends Error {}

export class BrokenDiffChainError extends Error {
  constructor(readonly files: string[]) {
    super(`Changes are missing before these files (a broken diff chain): ${files.join(', ')}`);
  }
}

export interface LoadOptions {
  /** This replica's short id (used only for stamping later writes). */
  device: string;
  /**
   * 'desktop': behave exactly like YNAB 4 (a broken chain or unreadable diff is an error).
   * 'resilient': Dollar Duty's reader. Unreadable or not-yet-complete diffs are left out and reported
   * (`unreadableDiffs`, `cantImport`), and a snapshot that is missing or can't be parsed falls back to the
   * next one; a snapshot that could not be downloaded fails the load. Same result whenever desktop succeeds
   * and nothing is reported left out; `exchange` publishes only then.
   */
  mode: 'desktop' | 'resilient';
  /** Only consider diffs whose end this vector dominates (to replay history up to a point). */
  upTo?: VV;
  /** Load from this snapshot instead of choosing one. */
  snapshot?: Snapshot;
  /** Check that the full file loaded from is written back as it was (LoadReport.snapshotRewrite). */
  checkRewrite?: boolean;
  /** Told how far the load is, for a screen to show: it changes nothing of the load, and what it throws is ignored. */
  onProgress?: (progress: LoadProgress) => void;
}

/**
 * How far a load is: reading a full file, then taking in the diffs after it (`done` of `total` read so far). `from` is
 * the full file's entities as read, before any diff: for a screen to list the budget's names while the diffs come in.
 * Nothing may change it.
 */
export type LoadProgress =
  | { step: 'read' }
  | { step: 'changes'; done: number; total: number; from?: ReadonlyMap<string, Entity> };

/** Tells `onProgress`, if there is one; a listener that throws stops nothing. */
function tell(onProgress: LoadOptions['onProgress'], progress: LoadProgress) {
  try {
    onProgress?.(progress);
  } catch {
    // A screen's trouble is not the load's.
  }
}

/** A full file to start from: `text` is the file as read, once `load` has read it. */
interface Source {
  device: string;
  load: () => Promise<Snapshot>;
  listed?: () => Promise<boolean>;
  text?: () => string | null;
}

export async function loadReplica(
  io: SyncIO,
  state: FolderState,
  opts: LoadOptions,
): Promise<{ replica: Replica; report: LoadReport }> {
  if (state.unreadableDevices.length && opts.mode === 'desktop') {
    throw new Error(
      `Desktop cannot read device file ${state.unreadableDevices[0].file}: ${state.unreadableDevices[0].error}`,
    );
  }
  const attempts: LoadReport['attempts'] = [];
  // Every device's folder is listed before any snapshot is read: the diffs to replay, and a store that keeps what it
  // downloaded (as src/adapters/dropbox does) knows from the listing whether its copy of a snapshot is the current one.
  const diffs = await listDiffs(io, state);
  const given = opts.snapshot;
  const sources: Source[] = given
    ? [{ device: '(given)', load: async () => given }]
    : snapshotCandidates(state.devices.map((d) => d.device)).map((d) => {
        const folder = join(state.dataPath, d.deviceGUID);
        let text: string | null = null;
        return {
          device: d.shortDeviceId,
          load: async () => {
            text = await io.read(join(folder, 'Budget.yfull'));
            return parseFull(text);
          },
          // Downloaded but not parsed: the file itself is bad. Not downloaded: was it there to download?
          listed: async () => text === null && (await io.list(folder)).includes('Budget.yfull'),
          text: () => text,
        };
      });
  const maxAttempts = opts.mode === 'desktop' ? 3 : sources.length;
  const prefetch = new Prefetcher<DiffRef>((ref) => io.read(ref.path));
  try {
    // The diffs the best snapshot's device says it covers are likely the ones to replay: fetch them while the
    // snapshot downloads. The snapshot's own knowledge is what decides, so a wrong guess only costs reads.
    const guess = opts.snapshot
      ? opts.snapshot.knowledge
      : snapshotCandidates(state.devices.map((d) => d.device))[0]?.knowledgeInFullBudgetFile;
    if (opts.snapshot || sources.length) {
      const known = parseVV(guess) ?? new Map<string, number>();
      prefetch.start(planImport(known, diffCandidates(diffs, opts)).canImport.map((c) => c.ref));
    }
    return await loadFrom(
      io,
      diffs,
      sources,
      maxAttempts,
      attempts,
      opts,
      prefetch,
      state.unreadableDevices.length === 0,
    );
  } finally {
    prefetch.stop();
  }
}

async function loadFrom(
  io: SyncIO,
  diffs: PlanInput<DiffRef>[],
  sources: Source[],
  maxAttempts: number,
  attempts: LoadReport['attempts'],
  opts: LoadOptions,
  prefetch: Prefetcher<DiffRef>,
  everyDeviceRead: boolean,
): Promise<{ replica: Replica; report: LoadReport }> {
  const tried = sources.slice(0, maxAttempts);
  let broken = 0;
  for (const source of tried) {
    let snap: Snapshot;
    tell(opts.onProgress, { step: 'read' });
    try {
      snap = await source.load();
    } catch (e) {
      // A snapshot that is there but could not be downloaded is no reason to start from an older one: that one can
      // be from before diffs desktop has since cleaned up. Only a snapshot that is missing or unreadable is.
      if (opts.mode === 'resilient' && source.listed && (await source.listed())) throw e;
      // Downloaded, and not JSON: the file itself is broken (a missing one may still be on its way).
      if (e instanceof SyntaxError && source.text?.() != null) broken++;
      attempts.push({ device: source.device, error: String(e) });
      continue;
    }
    // Before the replay: the file as it was read, nothing of the diffs in it.
    const text = opts.checkRewrite ? source.text?.() : null;
    const snapshotRewrite = text
      ? compareFullFiles(serializeFull(snap.entities, snap.knowledge ?? '', snap.extraRoot, snap.childless), text)
      : null;
    try {
      const result = await replay(io, diffs, snap, opts, prefetch);
      return {
        replica: result.replica,
        report: { ...result.report, snapshotDevice: source.device, snapshotRewrite, attempts },
      };
    } catch (e) {
      // Desktop rethrows a broken chain at once instead of trying the next snapshot. A store failure is not the
      // snapshot's fault either.
      if (opts.mode === 'desktop' || e instanceof StoreFailure) throw e;
      attempts.push({ device: source.device, error: String(e) });
    }
  }
  const why = `Could not load this budget: ${attempts.map((a) => `${a.device}: ${a.error}`).join('; ') || 'no device has a full snapshot'}`;
  throw everyDeviceRead && tried.length > 0 && broken === tried.length
    ? new UnreadableBudgetError(why)
    : new Error(why);
}

function diffCandidates(diffs: PlanInput<DiffRef>[], opts: LoadOptions) {
  return diffs.filter((c) => !opts.upTo || dominatesEnd(opts.upTo, c.name));
}

async function replay(
  io: SyncIO,
  diffs: PlanInput<DiffRef>[],
  snap: Snapshot,
  opts: LoadOptions,
  prefetch: Prefetcher<DiffRef>,
) {
  const knowledge = parseVV(snap.knowledge) ?? new Map<string, number>();
  const replica = new Replica({ device: opts.device, childless: snap.childless }, snap.entities, knowledge);
  const candidates = diffCandidates(diffs, opts);
  // The diffs are all read before any is taken in (importPlanned), so `from` is the full file as read while they come.
  const from = snap.entities;
  const onProgress =
    opts.onProgress && ((p: LoadProgress) => opts.onProgress?.(p.step === 'changes' ? { ...p, from } : p));
  const done = await importAvailable(
    replica,
    candidates,
    (ref) => io.read(ref.path),
    (ref) => ref.file,
    opts.mode,
    prefetch,
    onProgress,
  );
  return {
    replica,
    report: {
      snapshotDevice: '',
      snapshotKnowledge: snap.knowledge ?? '',
      snapshotDataVersion: snap.dataVersion,
      snapshotRootKeys: Object.keys(snap.extraRoot),
      snapshotRewrite: null,
      attempts: [],
      diffsImported: done.imported,
      cantImport: done.cantImport,
      unreadableDiffs: done.unreadableDiffs,
      import: done.report,
      finalKnowledge: formatVV(replica.knowledge),
    } satisfies LoadReport,
  };
}

/**
 * Plans, reads and imports every diff the replica can take, in the order given (desktop's). A file that can't be
 * read yet, because the storage is still filling it, is left for a later sync and the rest planned again without it;
 * desktop fails instead, and fails on a broken chain too.
 */
export async function importAvailable<T>(
  replica: Replica,
  candidates: PlanInput<T>[],
  read: (ref: T) => Promise<string> | string,
  fileOf: (ref: T) => string,
  mode: LoadOptions['mode'],
  prefetch?: Prefetcher<T>,
  onProgress?: LoadOptions['onProgress'],
): Promise<{
  imported: number;
  cantImport: string[];
  alreadyKnown: string[];
  unreadableDiffs: LoadReport['unreadableDiffs'];
  report: ImportReport;
}> {
  const unreadableDiffs: LoadReport['unreadableDiffs'] = [];
  const own = !prefetch;
  const pf = prefetch ?? new Prefetcher<T>(read);
  try {
    return await importPlanned(replica, candidates, pf, fileOf, mode, unreadableDiffs, onProgress);
  } finally {
    if (own) pf.stop();
  }
}

async function importPlanned<T>(
  replica: Replica,
  candidates: PlanInput<T>[],
  pf: Prefetcher<T>,
  fileOf: (ref: T) => string,
  mode: LoadOptions['mode'],
  unreadableDiffs: LoadReport['unreadableDiffs'],
  onProgress?: LoadOptions['onProgress'],
): Promise<{
  imported: number;
  cantImport: string[];
  alreadyKnown: string[];
  unreadableDiffs: LoadReport['unreadableDiffs'];
  report: ImportReport;
}> {
  for (;;) {
    const plan = planImport(replica.knowledge, candidates);
    // All of the plan's diffs are asked for now; they are taken in one at a time, in plan order, so the first bad one
    // in that order is the one that counts, as when they were read one by one.
    pf.start(plan.canImport.map((c) => c.ref));
    const diffs: SyncDiff[] = [];
    let bad: PlanInput<T> | null = null;
    const total = plan.canImport.length;
    tell(onProgress, { step: 'changes', done: 0, total });
    for (const c of plan.canImport) {
      try {
        const got = await pf.get(c.ref);
        if (!got.ok) throw got.error;
        diffs.push(parseDiff(got.text));
        tell(onProgress, { step: 'changes', done: diffs.length, total });
      } catch (e) {
        // The store refusing or the connection dropping says nothing about the file: the load fails, as a sync cut off.
        if (e instanceof StoreFailure) throw e;
        if (mode === 'desktop') throw new Error(`Could not read diff ${fileOf(c.ref)}: ${e}`);
        unreadableDiffs.push({ file: fileOf(c.ref), error: String(e) });
        bad = c;
        break;
      }
    }
    if (bad) {
      candidates = candidates.filter((c) => c !== bad);
      continue;
    }
    if (plan.cantImport.length && mode === 'desktop')
      throw new BrokenDiffChainError(plan.cantImport.map((c) => fileOf(c.ref)));
    const report = replica.importDiffs(diffs);
    return {
      imported: diffs.length,
      cantImport: plan.cantImport.map((c) => fileOf(c.ref)),
      alreadyKnown: plan.alreadyKnown.map((c) => fileOf(c.ref)),
      unreadableDiffs,
      report,
    };
  }
}

function dominatesEnd(upTo: VV, name: DiffName): boolean {
  for (const [d, n] of name.end) if ((upTo.get(d) ?? 0) < n) return false;
  return true;
}
