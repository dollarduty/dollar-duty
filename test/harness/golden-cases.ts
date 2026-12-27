// A golden case on disk, shared by the tool that makes them (CONTRIBUTING.md) and the replay that runs in
// ordinary Vitest (test/golden.test.ts). Nothing here runs YNAB 4, so the replay needs no AIR, Java or Mac.
//
// A case is a folder under test/fixtures/golden/<name>/:
//   case.json              what made it: the input, desktop's actions, Dollar Duty's writes, the month it is judged at,
//                          and the archives that made it
//   input/                 the budget folder before, only for a case that does not start from a repository fixture
//   after/                 the files desktop wrote (its .ydiff/.yfull/.ydevice), overlaid on the input to reach its state
//   expected.json          desktop's own numbers for the months this case judges (clean, no errors)
//   expected.csv           desktop's Budget.csv, byte for byte
//   expected-register.csv  desktop's Register.csv, byte for byte
//
// The maker refuses to change a golden unless the change is accepted, so this module never edits anything itself.

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Change } from '../../src/engine/budget/changes';
import { type Entity, openFolder } from '../../src/engine/sync';
import { join as pjoin } from 'node:path';
import { compareStates } from './compare';
import { nodeIO } from './node-io';
import type { Action, OracleResult } from './oracle-types';
import { openPhone, type Phone } from './phone';
import { assertOnlyOwnFilesChanged, checkDiffFile, deriveShapesFromBudgets, ProtocolViolation } from './validator';

export const ROOT = resolve(import.meta.dirname, '../..');
export const FIXTURES = join(ROOT, 'test/fixtures');
export const GOLDEN = join(FIXTURES, 'golden');

/** What Dollar Duty writes, through the app's own change API, in the sync direction of a case. */
export interface PhoneWrites {
  /** How desktop lists the phone. */
  name: string;
  /** The generator for every id the app makes, so the same run can be replayed: see idsFor. */
  seed: number;
  /**
   * The app's changes, in order. An id the app has not made yet is named "$created:<entityType>:<n>" (the nth new entity
   * of that type, counted from the run's start, in id order within one change); the runner fills it in as it goes, so a
   * case can edit or delete what it made without knowing the app's GUIDs.
   */
  changes: Change[];
  /** Register as a digit device (Env.digitIds) instead of the next free letter. */
  digitIds?: boolean;
}

/** Which desktop made a golden: the commit, the day, and the archives its code and toolchain came from. */
export interface MadeBy {
  commit: string;
  date: string;
  /** SHA-256 of the oracle.swf the run built (Oracle.app/Contents/Resources/oracle.swf). */
  oracleSha256: string;
  /** SHA-256 of the YNAB 4 app that was run. */
  ynab4Sha256: string;
  /** SHA-256 of vendor/flex/apache-flex-sdk-4.16.1-bin.tar.gz. */
  flexSha256: string;
}

export interface GoldenCase {
  name: string;
  dir: string;
  /** The repository fixture the case starts from; null when it starts from a copied input/. */
  from: string | null;
  /** Desktop's own edits, for the desktop → phone direction. */
  actions: Action[] | null;
  /** Dollar Duty's own writes, for the phone → desktop direction. */
  phoneWrites: PhoneWrites | null;
  /**
   * Desktop's actions run BEFORE Dollar Duty's writes (and its own save is kept in before/), so the phone imports a change
   * desktop already made. That is how a case reaches two devices editing the same thing.
   */
  actionsFirst?: boolean;
  /** The month Dollar Duty is judged at, "yyyy-mm", so nothing depends on today. */
  month: string;
  /**
   * The day both clocks are set to, "yyyy-mm-dd": desktop's and the phone's.
   * Desktop makes months and enters due schedules by today's date each time it opens a budget, so a case run on the real
   * date would come out differently as the calendar moves.
   */
  today: string;
  madeBy: MadeBy;
  /** One line when Dollar Duty still disagrees with desktop: the replay asserts the check STILL fails, so a fix is noticed. */
  knownBad?: string | null;
}

/** Desktop's numbers as a case freezes them: its result for the months the case judges, and nothing else. */
export interface Expected {
  /** False when the oracle's run had a failed step or an error in desktop's log; a golden is only made from true. */
  clean: boolean;
  /** Desktop's own error lines from the run; must be empty. */
  desktopErrors: string[];
  /** Only the months the case judges (the 60 Dollar Duty shows at `month`), so the goldens stay small. */
  result: OracleResult;
}

export const caseFile = (c: GoldenCase) => join(c.dir, 'case.json');
export const expectedFile = (c: GoldenCase) => join(c.dir, 'expected.json');
export const budgetCsvFile = (c: GoldenCase) => join(c.dir, 'expected.csv');
export const registerCsvFile = (c: GoldenCase) => join(c.dir, 'expected-register.csv');
export const afterDir = (c: GoldenCase) => join(c.dir, 'after');
export const beforeDir = (c: GoldenCase) => join(c.dir, 'before');

/** Reads one case.json. */
export function readCase(dir: string): GoldenCase {
  const raw = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')) as Partial<GoldenCase>;
  if (!raw.name || !raw.month || !raw.today || !raw.madeBy)
    throw new Error(`${dir}/case.json needs name, month, today and madeBy`);
  return {
    name: raw.name,
    dir,
    from: raw.from ?? null,
    actions: raw.actions ?? null,
    phoneWrites: raw.phoneWrites ?? null,
    actionsFirst: raw.actionsFirst ?? false,
    month: raw.month,
    today: raw.today,
    madeBy: raw.madeBy,
    knownBad: raw.knownBad ?? null,
  };
}

/** Every case in the golden folder, sorted by name; `only` keeps the names given. */
export function cases(only: string[] = []): GoldenCase[] {
  if (!existsSync(GOLDEN)) return [];
  const all = readdirSync(GOLDEN)
    .map((n) => join(GOLDEN, n))
    .filter((d) => statSync(d).isDirectory() && existsSync(join(d, 'case.json')))
    .sort()
    .map(readCase);
  if (!only.length) return all;
  const missing = only.filter((n) => !all.some((c) => c.name === n));
  if (missing.length) throw new Error(`no golden case named ${missing.join(', ')}`);
  return all.filter((c) => only.includes(c.name));
}

/** Writes case.json, with its keys in one order so `make` does not churn the file. */
export function writeCase(c: GoldenCase) {
  const out: Record<string, unknown> = { name: c.name, from: c.from };
  if (c.actions) out.actions = c.actions;
  if (c.phoneWrites) out.phoneWrites = c.phoneWrites;
  if (c.actionsFirst) out.actionsFirst = true;
  out.month = c.month;
  out.today = c.today;
  out.madeBy = c.madeBy;
  if (c.knownBad) out.knownBad = c.knownBad;
  writeFileSync(caseFile(c), `${JSON.stringify(out, null, 1)}\n`);
}

/** The folder a case starts from: a repository fixture, or the case's own copied input/. */
export function inputOf(c: GoldenCase): string {
  if (c.from) return join(FIXTURES, c.from);
  const own = join(c.dir, 'input');
  if (!existsSync(own)) throw new Error(`${c.name}: no input/ and no from in case.json`);
  return own;
}

/** A fresh copy of the case's input, ready for desktop or for Dollar Duty to work in. */
export function copyInput(c: GoldenCase, dest: string): string {
  rmSync(dest, { recursive: true, force: true });
  cpSync(inputOf(c), dest, { recursive: true });
  return dest;
}

/** Overlays the files desktop wrote (after/) on a copy of the input: the state desktop reached. */
export function overlayAfter(c: GoldenCase, dest: string): boolean {
  return overlayDir(afterDir(c), dest);
}

/** Overlays the files desktop wrote before Dollar Duty did (before/): the folder the phone starts from in a conflict case. */
export function overlayBefore(c: GoldenCase, dest: string): boolean {
  return overlayDir(beforeDir(c), dest);
}

/** Writes a saved tree over `dest`, file by file, so an existing folder gains exactly those files. */
export function overlayDir(dir: string, dest: string): boolean {
  if (!existsSync(dir)) return false;
  writeTree(dest, readTree(dir));
  return true;
}

/** A scratch folder outside the repository. */
export function newTemp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `golden-${prefix}-`));
}

/**
 * The ids Dollar Duty makes in a golden run: GUID-shaped, upper case, and the same every time from the case's seed.
 * The first is the phone's device GUID, then one per entity the app creates, in the order it creates them.
 */
export function idAt(seed: number, n: number): string {
  const head = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${head}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export function idsFor(seed: number): () => string {
  let n = 0;
  return () => idAt(seed, ++n);
}

export interface PhoneRun {
  phone: Phone;
  device: { letter: string; guid: string };
  /** How many diff files Dollar Duty published. */
  diffs: number;
}

/**
 * Dollar Duty makes the case's writes in `folder`, one diff per change, through the same app API the screens use. Throws
 * when the sync fails, when anything but the phone's own device file and diffs changed, or when a published diff fails
 * the protocol validator. The device file of this first registration is not judged here: with no newer diff in the
 * folder desktop's import rule for it cannot be exercised; YNAB 4 itself judges it when the goldens are made.
 */
export async function runPhoneWrites(folder: string, pw: PhoneWrites, o: { today?: string } = {}): Promise<PhoneRun> {
  const shapes = (await deriveShapesFromBudgets(nodeIO, [folder])).shapes;
  const before = readTree(folder);
  // The phone enters what is due by its today after each sync, as desktop does on open: a replay pins it to the day
  // desktop made the case, or the dates it enters move with the calendar.
  const [y, m, d] = (o.today ?? '').split('-').map(Number);
  const clock = o.today ? () => new Date(y, m - 1, d, 12).getTime() : undefined;
  const phone = await openPhone(folder, {
    folder: nodeIO,
    name: pw.name,
    newId: idsFor(pw.seed),
    clock,
    digitIds: pw.digitIds,
  });
  const created = new Map<string, string[]>();
  const fill = (value: unknown): unknown => {
    if (typeof value === 'string') {
      // A suffix names what desktop's ids hang on it: "$created:subTransaction:2_T_0" is that line's other side.
      const m = /^\$created:([A-Za-z]+):(\d+)(_T_\d+)?$/.exec(value);
      if (!m) return value;
      const id = created.get(m[1])?.[Number(m[2]) - 1];
      if (!id) throw new Error(`${pw.name}: ${value} names an entity this run has not made yet`);
      return id + (m[3] ?? '');
    }
    if (Array.isArray(value)) return value.map(fill);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
    return value;
  };
  // A split's lines ride inside their transaction; flatten them so a case can name one.
  const flatten = (entities: ReadonlyMap<string, Entity>): Map<string, Entity> => {
    const out = new Map<string, Entity>();
    for (const e of entities.values()) {
      out.set(e.entityId, e);
      for (const child of (e.subTransactions as Entity[] | undefined) ?? []) out.set(child.entityId, child);
    }
    return out;
  };
  let seen = flatten((await openFolder(nodeIO, folder, { as: 'phone' })).entities);
  for (const raw of pw.changes) {
    await phone.send(fill(raw) as Change);
    const now = flatten((await openFolder(nodeIO, folder, { as: 'phone' })).entities);
    const made = new Map<string, string[]>();
    for (const [id, e] of now) if (!seen.has(id)) made.set(e.entityType, [...(made.get(e.entityType) ?? []), id]);
    for (const [type, ids] of made) {
      // A split's lines are numbered in their own order, not by GUID: "$created:subTransaction:1" is the first line.
      if (type === 'subTransaction') {
        const lineIndex = (id: string) => {
          const parent = now.get(String(now.get(id)?.parentTransactionId)) as Entity | undefined;
          const lines = (parent?.subTransactions as Entity[] | undefined) ?? [];
          return lines.findIndex((l) => l.entityId === id);
        };
        ids.sort((a, b) => lineIndex(a) - lineIndex(b) || (a < b ? -1 : 1));
      } else {
        // The other side of a split's transfer line comes after the transactions the change made, so "$created:transaction:n"
        // names the split whatever its GUID; a case names the other side by its line ("…:subTransaction:2_T_0").
        const lineSide = (id: string) =>
          /_T_\d+$/.test(id) && now.get(id.replace(/_T_\d+$/, ''))?.entityType === 'subTransaction';
        ids.sort((a, b) => Number(lineSide(a)) - Number(lineSide(b)) || (a < b ? -1 : 1));
      }
      created.set(type, [...(created.get(type) ?? []), ...ids]);
    }
    seen = new Map(now);
  }
  const device = await phone.device();
  // A sync that sent something also backs the budget up (desktop does after a save); the backup is not this device's
  // state file, so it is set aside here as desktop's own retention does.
  const ours = (tree: Map<string, string>) =>
    new Map([...tree].filter(([p]) => !/(^|\/)Backup_[^/]*\.y4backup$/.test(p) && !p.includes('/Exports/')));
  assertOnlyOwnFilesChanged(ours(before), ours(readTree(folder)), {
    deviceGUID: device.guid,
    shortDeviceId: device.letter,
  });
  const { dataPath } = await openFolder(nodeIO, folder, { as: 'phone' });
  const dir = pjoin(dataPath, device.guid);
  const diffs = (await nodeIO.list(dir)).filter((f) => f.endsWith('.ydiff')).sort();
  if (!diffs.length) throw new Error(`${pw.name} published no diff for its ${pw.changes.length} changes`);
  const unverified = new Set<string>();
  for (const name of diffs) {
    const findings = checkDiffFile(name, await nodeIO.read(pjoin(dir, name)), shapes, {
      deviceGUID: device.guid,
      shortDeviceId: device.letter,
    });
    const bad = findings.filter((f) => f.severity === 'violation');
    if (bad.length) throw new ProtocolViolation(bad);
    for (const f of findings) unverified.add(f.key);
  }
  const unvouched = [...unverified].filter((k) => !(k in UNVERIFIED_ALLOWED));
  if (unvouched.length)
    throw new Error(
      `${pw.name} wrote what desktop's own files never show, and no reason is on record: ${unvouched.join(', ')}`,
    );
  return { phone, device, diffs: diffs.length };
}

/**
 * Fields desktop fills in itself when it takes in a diff, so a replay that differs only here has not lost a value Dollar Duty
 * wrote. Each is listed with why; anything else is a difference to report.
 */
export const DESKTOP_FRESH_FIELDS: Record<string, string> = {};

/**
 * What desktop's own serialisers never show in the fixture (no budget here has a split or a schedule), with why the
 * app's values are still desktop's own. Same list as the desktop judge's: a shape check is only as good as the oracle.
 */
export const UNVERIFIED_ALLOWED: Record<string, string> = {
  'category.cachedBalance':
    "Desktop's own cachedBalance, 0 in every snapshot the shapes are learned from; the app carries a desktop category's value unchanged when it renames or hides it.",
  scheduledTransaction:
    "Desktop's own shape. No fixture has one, so no shape is learned; the fields are the oracle's own register saves for a schedule, and desktop must load and save each back.",
  subTransaction:
    "Desktop's own shape. No fixture has a split, so no shape is learned; the fields are the oracle's own split editor saves, and desktop must load and save each back.",
  payeeStringCondition:
    "Desktop's own, the import rule a payee rename adds. No fixture has one, so no shape is learned; desktop must load it under the right payee.",
};

/** Everything under `dir` by the path relative to it, for comparing a folder before and after a run. */
export function readTree(dir: string, into = new Map<string, string>(), base = dir): Map<string, string> {
  for (const f of readdirSync(dir)) {
    const full = join(dir, f);
    if (statSync(full).isDirectory()) readTree(full, into, base);
    else into.set(full.slice(base.length + 1), readFileSync(full, 'utf8'));
  }
  return into;
}

/** Writes a tree of relative path → content under `dir`. */
export function writeTree(dir: string, files: ReadonlyMap<string, string>) {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** Reads a case's frozen numbers. */
export function readExpected(c: GoldenCase): Expected {
  return JSON.parse(readFileSync(expectedFile(c), 'utf8')) as Expected;
}

/** Reads a case's frozen CSV export: desktop's Budget.csv and Register.csv, byte for byte. */
export function readCsv(c: GoldenCase): { budget: string; register: string } {
  return { budget: readFileSync(budgetCsvFile(c), 'utf8'), register: readFileSync(registerCsvFile(c), 'utf8') };
}

export interface SyncComparison {
  entities: number;
  problems: string[];
}

/**
 * Dollar Duty's state after its writes against the state desktop reached (input + after/), entity by entity. Only
 * DESKTOP_FRESH_FIELDS is set aside; every other value Dollar Duty wrote must be what desktop kept.
 */
export function compareSyncStates(
  mine: ReadonlyMap<string, Entity>,
  desktop: ReadonlyMap<string, Entity>,
): SyncComparison {
  const strip = (entities: ReadonlyMap<string, Entity>) => {
    const out = new Map<string, Entity>();
    for (const [id, e] of entities) {
      const copy = { ...e } as Record<string, unknown>;
      for (const key of Object.keys(DESKTOP_FRESH_FIELDS)) {
        const [type, field] = key.split('.');
        if (e.entityType === type) delete copy[field];
      }
      out.set(id, copy as Entity);
    }
    return out;
  };
  const d = compareStates(strip(mine), strip(desktop));
  const problems = [
    ...d.onlyLeft.map((id) => `${id}: Dollar Duty has it, desktop does not`),
    ...d.onlyRight.map((id) => `${id}: desktop has it, Dollar Duty does not`),
    ...d.differing.map((x) => `${x.entityType} ${x.entityId}: ${JSON.stringify(x.fields).slice(0, 500)}`),
  ];
  return { entities: d.compared, problems };
}

/** The entities a reader loads from a folder; `desktop` also refuses a folder YNAB 4 would refuse. */
export async function entitiesOf(folder: string, as: 'phone' | 'desktop' = 'phone'): Promise<Map<string, Entity>> {
  const loaded = await openFolder(nodeIO, folder, { as });
  if (as === 'desktop' && !loaded.opens) throw new Error(`${folder} is not a folder desktop opens: ${loaded.why}`);
  return new Map(loaded.entities);
}
