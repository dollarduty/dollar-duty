// The types the budget hands to its clients: the screens, the shell, the adapters and the tests. Kept apart from the
// session's code so that the modules under it (send, view-of, journal) depend on these shapes, not on the
// session, and there is no cycle between them.
import type { BudgetData, Done, FlagNames, Outline, PayeeMode, PayeeModes } from '../model';
import type { Change, ImportPlan, Planned } from '../changes';
import type {
  ExportFile,
  ExportKind,
  ExportView,
  ItemisedReport,
  Report,
  ReportChoices,
  ReportFilter,
  ReportItem,
  ReportKind,
} from '../reports';
import type { ActivityParts, Ledger, LinePayees, MonthRange, Page, Results, SearchSuggestion } from '../view';
import type { RecentMoves } from './recent-moves';
import type { KeptSettings } from './kept-settings';
import type { CustomViewValue, CustomViews, ViewChoice } from '../plan';
import type { Wake } from './pull';
import type { Adoptable, Backup, BrowseIO, Entity, NewBudget } from '../../sync';

export type { Adoptable };
import type { KeyValue } from '../../kv';
import type { ImportFormats } from '../../core/nynab-types';
import type { Rules } from '../../core/math';
import type { NumberLook } from '../../core/number-look';
import type { Target } from '../../core/targets';
import type { LoanTerms } from '../../core/loans';
import type { FreshStart } from './fresh-start';

// What stands in the way of a save or a sync, as facts. The budget never words them: src/engine/words/problem.ts does.
/** Why a save, a sync or a listing did not go through. Each kind is a fact; `reason` is the text the phone or the sync gave. */
export type Problem =
  | { kind: 'offline' }
  /** Changes are saved on this phone and some were not uploaded: the sync gave up its rounds. */
  | { kind: 'still-waiting' }
  /** Another tab holds the sync lock. Its sync sends what this tab saved, too. */
  | { kind: 'other-tab' }
  /** The phone refused the write (storage full): the change is not saved. */
  | { kind: 'not-saved'; reason: string }
  /** The store said why it refused (StoreFailure): signed out, a conflict, no space, or the connection dropped. */
  | { kind: 'signed-out' | 'conflict' | 'no-space' | 'transport'; detail: string }
  /** This browser has no device in the budget, and the budget has devices of this app it could be: the person chooses. */
  | { kind: 'choose-device'; devices: Adoptable[] }
  /** The YNAB folder of this Dropbox holds no budget, so nothing opened (and nothing was written). */
  | { kind: 'no-budget' }
  /** The budget's own files could not be read (no snapshot loads): only then is its latest backup offered. */
  | { kind: 'unreadable'; reason: string }
  /** The browser has no Web Locks, so the budget cannot sync safely; `reason` is the upgrade message. */
  | { kind: 'unsupported-browser'; reason: string }
  /** A sync or a listing failed for `reason`. */
  | { kind: 'failed'; reason: string };

/** What saving a change came to: saved, or why the phone refused. The screens word the reason. */
export type Saved = { saved: true } | { saved: false; problem: Problem };

/**
 * The budget's keys on this phone, as a key-value store that also says when another tab changes one. A write is durable
 * when it returns, so a change made with no signal survives a reload. Keys are the budget's own names (see budgetKeys).
 */
export interface Journal extends KeyValue {
  /** Calls back with the name of each key another tab changed. The budget keeps only its own names. */
  onOtherTab(changed: (key: string) => void): void;
}

/**
 * What a tab needs from the browser. Each member is named for the promise it makes, not for the technology behind it.
 */
export interface Env {
  journal: Journal;
  /** The entities of each budget as last synced. The phone may forget them: losing them only costs a download. */
  snapshot: { load(path: string): Promise<Entity[] | null>; save(path: string, entities: Entity[]): Promise<void> };
  /** The YNAB 4 budget folder. `create` rejects when the file exists: it is how two devices avoid overwriting each other. */
  folder: BrowseIO;
  /** Runs `fn` holding the sync's exclusive lock, waiting for another tab if it has one. `onWaiting` is called once when it must wait. */
  exclusive<T>(fn: () => Promise<T>, onWaiting?: () => void): Promise<T>;
  /** The time now, in milliseconds. */
  clock(): number;
  /** A fresh id, an upper-case GUID like the ones desktop writes: for entities, history entries and this browser's device. */
  newId(): string;
  /** Asks the browser to keep this phone's storage. The budget calls it only when the phone holds work. */
  durable(): void;
  /** `onWake` hears the network come back, the window come to the front, and a tick each minute the window is in sight (pull.ts). */
  network: { online(): boolean; onWake(wake: (reason: Wake) => void): void };
  /**
   * Whether this browser keeps a Budget.yfull of its own in the folder as it syncs, which YNAB 4 then loads the budget
   * from. On where a host leaves it out; YNAB 4 was tested opening one.
   */
  fullFiles?(): boolean;
  /**
   * Whether a new device of this app registers as a digit (0..9), spending none of YNAB 4's 26 letters (sync letters.ts
   * pickNewDeviceId). On where a host leaves it out; YNAB 4 was tested reading one.
   */
  digitIds?(): boolean;
  /**
   * Whether, once that full file has outlived a sync, it archives and then deletes the old diffs the file lets go, as
   * desktop deletes them (snapshot.ts cleanUpDiffs, archive.ts), at most once a day. Off where a host leaves it out.
   * Putting archived diffs back when this device's full file is lost happens in every sync, whatever this says.
   */
  cleanUpDiffs?(): boolean;
}

/**
 * How far a sync is in reading the budget, while the phone has no copy of it yet (a first open): its full file, then the
 * diffs after it, `done` of `total` read. Once the full file is read, `outline` lists its categories, for the screen to
 * draw the budget's rows (no figures) while the diffs come in.
 */
export type SyncProgress = { step: 'read' } | { step: 'changes'; done: number; total: number; outline?: Outline };

export interface Status {
  kind: 'idle' | 'syncing' | 'waiting' | 'ok' | 'error';
  /** Why the last sync failed or what it waits for, as a fact; null when there is nothing to say. */
  problem: Problem | null;
  /** A syncing budget the phone has no copy of yet: how far the sync is in reading it. Absent otherwise. */
  progress?: SyncProgress;
  /** When a sync last finished, or null before the first. */
  lastSync: number | null;
}

export interface BudgetView extends BudgetData {
  /** The day on the phone's clock, "yyyy-mm-dd", as the view was made. The screens take the date from here, not from the clock. */
  today: string;
  /** Changes an earlier version of the app kept on this phone and never sent: this version cannot send them, so the person is asked to discard them. */
  earlierChanges: number;
  /** Changes the last sync set aside: they can't be written to the budget now and wait on this device. */
  notSent: number;
  /** The open budget's folder; '' when none is open. */
  path: string;
  name: string;
  /** Whether the budget has been read: from this phone's copy, or by the first sync. Nothing can be changed before. */
  loaded: boolean;
  status: Status;
  /** The account this budget's new transactions start in when one is chosen for it; null for "Last Used". */
  defaultAccount: string | null;
  /** This browser's device letter in the budget; '' before the first sync. */
  device: string;
  /** The budget's devices as of the last sync; none before it. */
  devices: LetterUsage;
  /** The other budgets on this phone with something waiting to upload, which signing out drops too. */
  waitingElsewhere: { name: string; waiting: number }[];
  /** The budget's custom views (new YNAB's Views), as kept beside the budget for every device, and the chips' order. */
  customViews: CustomViews;
  /** The loan details kept beside the budget (new YNAB's rate, minimum payment, escrow), by account id. */
  loans: Record<string, LoanTerms>;
  /** What the person calls each flag, by its colour; one with no name goes by its colour. */
  flagNames: FlagNames;
  /** The split lines with a payee of their own, by the line's id; any other goes by its transaction's. */
  linePayees: LinePayees;
  /** Whether its schedules can be set to only remind (reminders.ts): a budget imported from Actual. */
  scheduleReminders: boolean;
}

/**
 * What happened to the open budget, as facts. The core never words it: the screens (src/ui/shell/toast.tsx) say it.
 * `entry` is the history entry that `undoOrRedo` takes to undo or redo the thing, or '' when there is none.
 */
export type Receipt =
  /** `ahead`: the transaction it moved to a day ahead, for the screens to offer to schedule (dated-ahead.ts scheduleOffer). */
  | { kind: 'recorded'; done: Done; entry: string; ahead?: string }
  | { kind: 'undone'; entry: string }
  | { kind: 'redone'; entry: string }
  /** The phone would have overwritten what desktop changed since, so it did not. */
  | { kind: 'refused'; verb: 'undo' | 'redo' }
  /** A sync found `count` steps of this kind that desktop had changed since, and did not write them. */
  | { kind: 'desktop-changed'; verb: 'undo' | 'redo' | 'save'; count: number }
  /** A sync found `count` changes this phone had saved that desktop changed at the same time and kept. */
  | { kind: 'change-lost'; count: number }
  /** A sync found `count` schedule edits of this phone's that desktop's concurrent change beat, and sent them again on top of it. */
  | { kind: 'change-reapplied'; count: number }
  /** A sync set this change aside: it can't be written now, and waits on this phone. `reason` is what the budget said. */
  | { kind: 'not-sent'; label: string; reason: string };

/** Why syncing every budget left something waiting, as facts. */
export type Unsynced = { kind: 'offline' } | { kind: 'failed'; problem: Problem } | { kind: 'unsendable' };

/** A budget as the screens list it. Same shape as the sync's, which fills it: the screens never import the sync. */
export interface Choice {
  path: string;
  name: string;
  kind: 'budget' | 'folder';
  /** When any device last synced to the budget (ISO 8601), if known. */
  edited: string | null;
}

export type DeviceKind = 'desktop' | 'ynab-app' | 'ours' | 'other';

export interface DeviceRow {
  letter: string;
  name: string;
  kind: DeviceKind;
  /** The device this browser syncs as. */
  thisBrowser: boolean;
  /** Whether it holds one of YNAB 4's 26 letters (a digit holds none). Absent in records saved before it existed. */
  usesLetter?: boolean;
}

/** How many device letters a budget uses, and what each device is. Same shape as the sync's. */
export interface LetterUsage {
  used: number;
  limit: number;
  level: 'ok' | 'warn' | 'full';
  devices: DeviceRow[];
}

export interface Found {
  choices: Choice[];
  /** Why nothing could be listed; null when the list is complete. */
  problem: Problem | null;
}

/** What changed: the budget whose state changed (null when any may have, as when another tab changed something), and the receipts of its change. */
export interface Changed {
  budget: string | null;
  told: Receipt[];
}

/** What the screens read of the open budget: its folder, the view they draw, its records, and a category's Activity figure. */
export interface BudgetReading {
  /** The budget's folder; '' for none. */
  readonly path: string;
  /** What the screens show now. The same object until something changes. */
  view(): BudgetView;
  /** Every record of the budget as it stands, in plain shapes: what the view leaves out (ledger.ts). Empty before the budget is loaded. */
  ledger(): Ledger;
  /**
   * What makes up a category's Activity figure in a month (yyyy-mm), as the budget's math counts it: its transactions,
   * and on new YNAB's rules the card spending moved into a card's payment category. Adds up to the figure.
   */
  activity(categoryId: string, month: string): ActivityParts;
}

/** The registers past what the view lists, their running balances, and search over them. */
export interface BudgetRegisters {
  /**
   * The next `count` older rows of a register after the row `before` (null for the first page): an account's past
   * what the view lists, or with 'all' the all-accounts register past `activity`, in whole days. Read on demand from the
   * budget the view was made from; empty before it is loaded. With `unreconciled`, the register with its reconciled
   * transactions hidden, paged from its start (`before` null for its first page), not from past the view's.
   */
  olderRows(register: string | 'all', before: string | null, count: number, unreconciled?: boolean): Page;
  /** Desktop's Running Balance column: an account's balance once each of its transactions is added, by id; none for 'all'. */
  runningBalances(register: string | 'all'): Record<string, number>;
  /**
   * Desktop's register search over all of a register ('all': every open account), in its search language
   * ("payee: Landlord, after: 10/1/2026"); `months` narrows it as desktop's date filter does. Empty before the budget
   * is loaded.
   */
  search(register: string | 'all', query: string, months?: MonthRange): Results;
  /** Desktop's search drop-down: the filters that fit the term being typed in a register's search. */
  searchSuggestions(register: string | 'all', text: string): SearchSuggestion[];
  /** The months a register's date filter chooses among: its first transaction's to its last's. */
  registerMonths(register: string | 'all'): MonthRange;
  /** The search desktop opens a category's transactions with: "Category: Master: Name, ". */
  categorySearch(categoryId: string): string;
}

/** Desktop's reports and exports, and the files they write. */
export interface BudgetReports {
  /** What desktop's reports can be filtered by, and the months they cover; null before the budget is loaded. */
  reportChoices(): ReportChoices | null;
  /** One of desktop's reports, with its filters; null before the budget is loaded. */
  report(kind: ReportKind, filter: ReportFilter): Report | null;
  /** The transactions and split lines behind a report's rows (reports.ts reportItems); empty before loading. */
  reportItems(kind: ItemisedReport, filter: ReportFilter): ReportItem[];
  /** A report's Export..., as the file desktop writes. */
  exportReport(report: Report): ExportFile;
  /**
   * Desktop's File → Export, as the files it writes: 'csv' the register and the budget, 'budget-csv' the budget alone,
   * 'qif' a file per account. With `view`, only that register view's transactions ("Export current register view only").
   * Empty before the budget is loaded.
   */
  export(kind: ExportKind, view?: ExportView): ExportFile[];
  /**
   * Desktop's File → Export writes into the Exports folder beside the budget's folder in Dropbox; this saves `files`
   * there, replacing a file of the same name, and resolves to the folder. Rejects, with words for the person, offline.
   */
  saveExports(files: ExportFile[]): Promise<string>;
}

/** Desktop's backups of the budget and its restore, and the Fresh Start that makes a new budget from it. */
export interface BudgetBackups {
  /** Desktop's backups of this budget in Dropbox (Load Another Version), newest first. */
  backups(): Promise<Backup[]>;
  /** Backs up the budget as last synced in its folder, as desktop does (its schedule thins older backups), unless this device made one in the last minute; resolves to the backup's file and folder. */
  backupNow(): Promise<{ file: string; folder: string }>;
  /**
   * Makes `backup` the budget, as desktop's Load Another Version does: every device registers again and loads it. Rejects,
   * with words for the person, while changes wait on the phone or when the backup can't be read.
   */
  restore(backup: Backup): Promise<void>;
  /**
   * Desktop's answer to a budget that can't be loaded: restores the newest backup that can be read, as `restore` does.
   * Resolves to the backup restored, or null when there is none.
   */
  restoreLatest(): Promise<Backup | null>;
  /**
   * Make a Fresh Start: a new budget from this one (fresh-start.ts), for Budgets.importBudget to write. Only reads this
   * budget; null before it is loaded.
   */
  freshStart(): FreshStart | null;
}

/** This browser's device in the budget, and joining the budget as a device. */
export interface BudgetDevices {
  /** This device's GUID in the budget, or null before it has synced. */
  deviceGUID(): string | null;
  /** This device's letter (or digit) in the budget, which starts every entityVersion it writes; null before it has synced. */
  deviceLetter(): string | null;
  /** Makes this browser the device `deviceGUID`, one of this app's in the budget (a 'choose-device' problem lists them), and syncs. */
  adoptDevice(deviceGUID: string): Promise<void>;
  /** This browser is a new device in the budget: it registers on the sync this starts. */
  registerNewDevice(): Promise<void>;
}

/** The changes a person makes and undoes, what the sync sends and takes in, and the preview of an import. */
export interface BudgetChanges {
  /** Saves a change to this budget on the phone and shows it at once. The sync starts shortly after. */
  change(c: Change): Saved;
  /**
   * Runs `work`, whose changes to the budget are held in memory and shown as made, and then kept all together; if it
   * rejects, or `keep` is false (a rehearsal), none is. No sync runs meanwhile, so `work` must not wait for one.
   */
  draft<T>(work: () => Promise<T>, keep?: boolean): Promise<T>;
  /** Undoes a history entry of this budget that is in effect, or redoes one that was undone. Refused when desktop changed the same thing since. */
  undoOrRedo(entry: string): void;
  /** Sends what waits in this budget and takes in what other devices did. Never rejects; the view's status says how it went. */
  sync(): Promise<void>;
  /**
   * YNAB's Recent Moves: money assigned to categories or moved between them, by every device, newest first, read from the
   * diffs in the budget's folder without writing to it. An amount before a change is given only where the folder proves
   * it. Changes still waiting on this browser are not in it until they are sent. Rejects offline.
   */
  recentMoves(): Promise<RecentMoves>;
  /** What importing `plan` would do (new, matched, already imported, before the account's start); null before loading. */
  importPreview(plan: ImportPlan): Planned | null;
}

/** The settings kept with the budget for every device, its formats, and the account new transactions start in. */
export interface BudgetSettings {
  /** The settings kept with this budget for every device, by name, with those chosen here and not sent yet; empty when none is. */
  settings(): KeptSettings;
  /**
   * Keeps settings with the budget, for every device of it: at once on this device, offline too, and by the next sync in
   * this device's own settings file beside the budget, never in YNAB 4's files. `others`, this device's other settings, go
   * along only when the budget has none kept yet.
   */
  keepSettings(changed: KeptSettings, others: KeptSettings): void;
  /**
   * Sets the currency and how amounts and dates are written, for every device of the budget. The YNAB 4 cultures are a
   * change like any other (undoable, kept until it syncs); a look they don't have is written to this device's own formats
   * file beside the budget, never to YNAB 4's files, and that needs a connection: it rejects as setLoan does, changing nothing.
   * Resolves to the change's own result.
   */
  setFormats(formats: ImportFormats & { look: NumberLook }): Promise<Saved>;
  /** Chooses the account this budget's new transactions start in, or clears the choice (null, "Last Used") for this budget only. */
  setDefaultAccount(accountId: string | null): void;
}

/** The plan kept beside the budget for every device: targets, custom views, loans, payee modes and schedule reminders. */
export interface BudgetPlan {
  /**
   * Sets a category's target (new YNAB's), or removes it with null, for every device of the budget: written to this
   * device's own targets file beside the budget, never to YNAB 4's files. Rejects, changing nothing, when offline, before
   * this device has synced, or when Dropbox refuses.
   */
  setTarget(categoryId: string, target: Target | null): Promise<void>;
  /** Sets several categories' targets at once, by category id, in one write; as setTarget otherwise. */
  setTargets(changes: Record<string, Target | null>): Promise<void>;
  /**
   * Saves custom views (by id; null removes one) and, with `order`, the order of the Budget screen's chips, for every
   * device of the budget: written to this device's own views file beside the budget, never to YNAB 4's files. Rejects,
   * changing nothing, when offline, before this device has synced, or when Dropbox refuses.
   */
  setViews(changes: { views?: Record<string, CustomViewValue | null>; order?: ViewChoice[] }): Promise<void>;
  /**
   * Sets an account's loan details, or removes them with null, for every device of the budget: written to this device's
   * own loans file beside the budget, never to YNAB 4's files. Rejects, changing nothing, when offline, before this
   * device has synced, or when Dropbox refuses.
   */
  setLoan(accountId: string, terms: LoanTerms | null): Promise<void>;
  /**
   * Sets how a payee's category is filled in, or with null, from the category last used, for every device of the budget:
   * written to this device's own payees file beside the budget, never to YNAB 4's files. Rejects as setLoan does.
   */
  setPayeeMode(payeeId: string, mode: PayeeMode | null): Promise<void>;
  /**
   * Sets every flag's name, by colour (one missing or blank goes by its colour), for every device of the budget: written
   * to this device's own flags file beside the budget, never to YNAB 4's files. Rejects as setLoan does.
   */
  setFlagNames(names: FlagNames): Promise<void>;
  /**
   * Sets whether a schedule only reminds, staying due until it is entered or skipped, or is entered on its day, for every
   * device of the budget: written to this device's own schedules file beside the budget, never to YNAB 4's files, so
   * YNAB 4 enters it either way. Rejects as setLoan does.
   */
  setScheduleReminder(scheduleId: string, remind: boolean): Promise<void>;
}

/**
 * One of this phone's budgets, as the screens show and change it. Its path is fixed when it is made: a change reaches the
 * budget it is for, even after another budget has been opened (the screens only ever hold the open one).
 */
export interface OpenBudget
  extends BudgetReading,
    BudgetRegisters,
    BudgetReports,
    BudgetBackups,
    BudgetDevices,
    BudgetChanges,
    BudgetSettings,
    BudgetPlan {}

/** What a budget made from another app's holds: YNAB 4's records, and what is kept beside them (sync/entries-file.ts). */
export interface ImportContents {
  entities: Map<string, Entity>;
  knowledge: string;
  formats: ImportFormats;
  /** Whether every account comes out as the source has it, and if not, why. */
  report: { ok: boolean; problems: string[] };
  targets: Record<string, Target>;
  loans: Record<string, LoanTerms>;
  /** What the person calls each flag, by its colour; one with no name goes by its colour. */
  flagNames: FlagNames;
  /** The payees split lines have of their own, by the line's id. */
  linePayees: Record<string, { payeeId: string; name: string }>;
  payees: PayeeModes;
  /** The schedules that only remind, from an app that has such; null from one that enters every one. */
  reminders: string[] | null;
}

/** A budget to make from another app's: `contents` converts it as of the day it is made, for whose rules it follows (YNAB 4's by default). */
export interface ImportSource {
  name: string;
  contents(today: string, rules: Rules): ImportContents;
  rules?: Rules;
  look?: NumberLook;
}

/** The budget `start` makes for someone who asked for one and has none; `made` hears its path, only when this start made it. */
export interface FirstBudget {
  budget: NewBudget & { name: string; rules?: Rules; look?: NumberLook };
  made(path: string): void;
}

/** This phone's budgets: which one is open, and the operations that cross budgets. */
export interface Budgets {
  /** The budget open now (path '' when none). The same object until another budget is opened or the phone forgets. */
  opened(): OpenBudget;
  /**
   * Opens a budget, and syncs it. Resolves to the budget opened once that first sync settles (it never rejects; the view's
   * status says how it went). What waits for the budget open before stays on this phone until it is opened again.
   */
  open(path: string): Promise<OpenBudget>;
  /** Without `path`, the budgets in the YNAB folder; with it, the budgets and folders in that folder. */
  find(path?: string): Promise<Found>;
  /**
   * Desktop's Create New Budget: a budget named `name` in the YNAB folder, made as desktop makes one, with this phone as its
   * first device. Resolves to the new budget's path, for `open`; it is not opened. Rejects, with a message for the person, when the
   * name or a locale is one desktop refuses, when offline, or when Dropbox fails part-way (which leaves no budget to open).
   */
  create(budget: NewBudget & { name: string; rules?: Rules; look?: NumberLook }): Promise<string>;
  /**
   * The rules a new budget is made on when the person hasn't picked: YNAB 4's, unless the person already has a budget on new
   * YNAB's (one imported from there), in the YNAB folder or open. `at` is the budget in use where none is open (the command
   * line's). Read from the budgets' own files, as this device may not have synced them yet and the rules are for good.
   * Rejects when they can't be read.
   */
  newBudgetRules(at?: string): Promise<Rules>;
  /**
   * A budget with another app's contents, made as `create` makes one: rejects, writing nothing, unless every account comes
   * out with the balances and transactions the source has. Resolves to its path. engine/import converts the contents.
   */
  importBudget(source: ImportSource): Promise<string>;
  /**
   * What the app does when nothing is open, in place of a list to choose from: opens the budget in the YNAB folder edited
   * last, or, when Dropbox says the folder has none, makes `first` there as `create` does and opens that. Without `first`
   * an empty folder is the problem 'no-budget' and nothing is written. Resolves once one is open, to null, or to why none
   * could be: a folder that can't be read is never taken for an empty one, so nothing is written then. Once per page,
   * however often asked.
   */
  start(first?: FirstBudget): Promise<Problem | null>;
  /**
   * Renames the budget at `at` to `name`, as YNAB 4 names it: its folder in Dropbox moves to the new name, and nothing in
   * it changes. What this phone keeps of it (what waits to sync, which device it is) goes with it. Rejects with words to
   * show, moving nothing, for a name desktop refuses or another budget has. Resolves to its new path.
   */
  rename(at: string, name: string): Promise<string>;
  /**
   * Deletes the budget at `at`: its folder in Dropbox, which keeps it among its deleted files, and everything this phone
   * kept of it, changes not yet synced too. When it was open, none is open after.
   */
  remove(at: string): Promise<void>;
  /** Syncs every budget on this phone with something waiting. Resolves to null when nothing is left waiting, or else why not. */
  syncAll(): Promise<Unsynced | null>;
  /** The name this phone is listed under in YNAB 4, as the budget publishes it. */
  deviceName(): string;
  /** Sets the name this phone is listed under in YNAB 4; the next sync publishes it. */
  setDeviceName(name: string): void;
  /** Discards what an earlier version of the app kept on this phone, unsent changes included. */
  discardEarlier(): void;
  /**
   * Drops what waits on this phone, and the open budget with it, and stops every sync. It does not touch Dropbox: signing
   * out of Dropbox belongs to the account (the shell's), which calls this after.
   */
  forget(): void;
  /** Calls `listener` whenever a budget's state changes, or another tab's, with the receipts of the budget it was for. Returns a stop function. */
  watch(listener: (changed: Changed) => void): () => void;
}
