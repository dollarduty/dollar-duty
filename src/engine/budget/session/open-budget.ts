// One budget as the screens show and change it (OpenBudget): what it reads comes from the budget as last synced with this
// phone's waiting changes, and each change goes to the part of the session that makes it.
import { liveFlagNames } from '../../core/flag-names';
import { chosenLook, lookOfCulture, sameLook } from '../../core/number-look';
import { budgetName, listBackups } from '../../sync';
import { keptTargets, ORDER_KEY } from '../plan';
import type { Desk } from './desk';
import type { Edits } from './edits';
import { buildReport, exportBudget, exportReport, reportChoices, reportItems } from '../reports';
import { fold, formatsProblem, previewImport } from '../changes';
import type { Folders } from './folders';
import { freshStart } from './fresh-start';
import { withDefaultAccount } from './journal';
import { liveSettings } from './kept-settings';
import {
  activityParts,
  categorySearch,
  ledgerOf,
  olderRows,
  registerMonths,
  reminderEntry,
  runningBalances,
  searchRows,
  searchSuggestions,
} from '../view';
import { makeView } from './make-view';
import { livePayeeModes } from '../model';
import { type MovesCache, newMovesCache, recentMoves } from './recent-moves';
import type { SideFiles } from './side-files';
import type { createSyncTimer } from './sync-timer';
import type { OpenBudget } from './types';

/** The parts of the session a budget is made of. */
export interface Parts {
  desk: Desk;
  sideFiles: SideFiles;
  edits: Edits;
  folders: Folders;
  syncTimer: ReturnType<typeof createSyncTimer>;
  /** How many changes an earlier version of the app left on this phone. */
  earlierChanges: () => number;
}

/** One budget as the screens show and change it. Each budget has one, and its path never changes. */
export function openBudget(at: string, parts: Parts): OpenBudget {
  const { desk, sideFiles, edits, folders, syncTimer } = parts;
  const { env, storage, statuses, synced, emit, read, save } = desk;
  const movesCache: MovesCache = newMovesCache();
  const budget: OpenBudget = {
    path: at,
    view: makeView(at, {
      record: read,
      recordText: storage.recordText,
      synced: synced.entities,
      status: statuses.get,
      device: (p) => storage.devices.shortDeviceId(p),
      defaultAccount: (p) => storage.choices.get().defaultAccounts[p] ?? null,
      waitingElsewhere: (p) =>
        storage
          .waitingAt()
          .filter((q) => q !== p)
          .map((q) => ({ name: budgetName(q), waiting: storage.waitingOf(q) })),
      earlier: parts.earlierChanges,
      today: desk.today,
    }),
    setDefaultAccount(account) {
      storage.choices.set({ defaultAccounts: withDefaultAccount(storage.choices.get().defaultAccounts, at, account) });
      emit(at);
    },
    olderRows(register, before, count, unreconciled) {
      const loaded = synced.entities(at);
      return loaded
        ? olderRows(loaded, read(at).log, register, before, count, unreconciled, read(at).rules)
        : { rows: [], more: false };
    },
    runningBalances(register) {
      const loaded = synced.entities(at);
      return loaded ? runningBalances(loaded, read(at).log, register) : {};
    },
    search(register, query, months) {
      const loaded = synced.entities(at);
      return loaded
        ? searchRows(loaded, read(at).log, register, query, desk.today(), months, read(at))
        : { rows: [], amounts: {}, total: 0 };
    },
    searchSuggestions(register, text) {
      const loaded = synced.entities(at);
      return loaded ? searchSuggestions(loaded, read(at).log, register, text, desk.today(), read(at)) : [];
    },
    registerMonths(register) {
      const loaded = synced.entities(at);
      const today = desk.today();
      return loaded
        ? registerMonths(loaded, read(at).log, register, today)
        : { from: today.slice(0, 7), to: today.slice(0, 7) };
    },
    activity(categoryId, month) {
      const loaded = synced.entities(at);
      return loaded
        ? activityParts(loaded, read(at).log, categoryId, month, read(at).rules)
        : { rows: [], amounts: {}, moved: [], total: 0 };
    },
    recentMoves() {
      if (!at) return Promise.resolve({ moves: [], unreadable: 0, noSnapshot: false });
      return recentMoves(env.folder, at, budget.view().currency.digits, movesCache);
    },
    categorySearch(categoryId) {
      const loaded = synced.entities(at);
      return loaded ? categorySearch(loaded, read(at).log, categoryId) : 'Category: , ';
    },
    export(kind, view) {
      const loaded = synced.entities(at);
      return loaded
        ? exportBudget(loaded, read(at).log, budgetName(at), kind, new Date(env.clock()), view, read(at))
        : [];
    },
    saveExports: (files) => folders.saveExports(at, files),
    freshStart() {
      const loaded = synced.entities(at);
      if (!loaded) return null;
      const rec = read(at);
      return freshStart(fold(loaded, rec.log).entities.values(), {
        name: `${budgetName(at)} Fresh Start`,
        today: desk.today(),
        rules: rec.rules ?? 'ynab4',
        targets: keptTargets(rec.targets),
        look: chosenLook(rec.formats, budget.view().currency.locale),
        flagNames: liveFlagNames(rec.flags),
      });
    },
    reportChoices() {
      const loaded = synced.entities(at);
      return loaded ? reportChoices(loaded, read(at).log, desk.today(), read(at).rules) : null;
    },
    report(kind, filter) {
      const [loaded, { log, rules, lines }] = [synced.entities(at), read(at)];
      return loaded ? buildReport(loaded, log, kind, filter, desk.today(), rules, lines) : null;
    },
    reportItems(kind, filter) {
      const [loaded, { log, rules, lines }] = [synced.entities(at), read(at)];
      return loaded ? reportItems(loaded, log, kind, filter, desk.today(), rules, lines) : [];
    },
    importPreview(plan) {
      const loaded = synced.entities(at);
      return loaded ? previewImport(loaded, read(at).log, plan, livePayeeModes(read(at).payees)) : null;
    },
    exportReport: (report) => exportReport(report, budgetName(at), synced.entities(at) ?? new Map(), read(at).log),
    backups: () => (at ? listBackups(env.folder, at) : Promise.resolve([])),
    restore: async (backup) => void (await folders.restore(at, [backup])),
    restoreLatest: async () => folders.restore(at, at ? await listBackups(env.folder, at) : []),
    adoptDevice: (guid) => folders.adopt(at, guid),
    registerNewDevice: async () => {
      if (!at) return;
      storage.devices.registerNew(at);
      await syncTimer.now(at);
    },
    change: (c) => edits.change(at, c),
    draft: (work, keep = true) => edits.draft(at, work, keep),
    undoOrRedo: (entry) => edits.undoOrRedo(at, entry),
    setTarget: (categoryId, target) => budget.setTargets({ [categoryId]: target }),
    async setTargets(changes) {
      const count = Object.keys(changes).length;
      if (!count) return;
      const unkept =
        count === 1
          ? 'The target was saved in Dropbox, but this phone couldn’t keep it; it shows at the next sync.'
          : 'The targets were saved in Dropbox, but this phone couldn’t keep them; they show at the next sync.';
      await sideFiles.set(at, 'targets', changes, { doing: 'Changing a target', unkept });
    },
    settings: () => (at ? { ...liveSettings(read(at).settings), ...read(at).settingsWaiting?.changed } : {}),
    keepSettings(changed, others) {
      if (!at) return;
      const rec = read(at);
      if (
        !save(at, { ...rec, settingsWaiting: { changed: { ...rec.settingsWaiting?.changed, ...changed }, others } })
          .saved
      )
        return;
      emit(at);
      edits.syncSoon(at);
    },
    setViews: ({ views = {}, order }) =>
      sideFiles.set(
        at,
        'views',
        { ...views, ...(order && { [ORDER_KEY]: order.filter((id) => id !== 'all') }) },
        {
          doing: 'Changing views',
          unkept: 'The views were saved in Dropbox, but this browser couldn’t keep them; they show at the next sync.',
        },
      ),
    setLoan: (accountId, terms) =>
      sideFiles.set(
        at,
        'loans',
        { [accountId]: terms },
        {
          doing: 'Changing loan details',
          unkept:
            'The loan details were saved in Dropbox, but this browser couldn’t keep them; they show at the next sync.',
        },
      ),
    setPayeeMode: (payeeId, mode) =>
      sideFiles.set(
        at,
        'payees',
        { [payeeId]: mode },
        {
          doing: 'Changing how a payee fills in its category',
          unkept:
            'The payee’s setting was saved in Dropbox, but this browser couldn’t keep it; it shows at the next sync.',
        },
      ),
    setFlagNames: (names) => sideFiles.setFlagNames(at, names),
    setScheduleReminder: (scheduleId, remind) =>
      sideFiles.set(at, 'schedules', reminderEntry(scheduleId, remind), {
        doing: 'Changing whether a schedule is entered automatically',
        unkept:
          'The schedule’s setting was saved in Dropbox, but this browser couldn’t keep it; it shows at the next sync.',
      }),
    async setFormats({ look, ...formats }) {
      if (!at) return { saved: true };
      const problem = formatsProblem(formats);
      if (problem) throw new Error(`${problem}.`);
      const now = budget.view().currency;
      const own = chosenLook(read(at).formats, formats.currencyLocale) ?? lookOfCulture(formats.currencyLocale);
      if (!sameLook(look, own)) {
        const device = sideFiles.deviceFor(at, 'Changing the number format');
        // The look first: until the budget is in its culture nothing shows it, so a failure here changes nothing.
        await sideFiles.keepLook(at, device, formats.currencyLocale, look);
      }
      if (formats.currencyLocale !== now.locale || formats.dateLocale !== now.dateLocale) {
        const saved = edits.change(at, { budgetFormats: formats });
        if (!saved.saved) return saved;
      }
      emit(at);
      return { saved: true };
    },
    sync: () => (at ? syncTimer.now(at) : Promise.resolve()),
    ledger() {
      const loaded = synced.entities(at);
      return ledgerOf(loaded ? fold(loaded, read(at).log).entities : new Map(), budget.view());
    },
    deviceGUID: () => (at ? storage.devices.deviceGUID(at) : null),
    deviceLetter: () => (at ? storage.devices.shortDeviceId(at) : null),
    backupNow: () => folders.backupNow(at),
  };
  return budget;
}
