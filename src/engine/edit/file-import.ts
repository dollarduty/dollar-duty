// Import Transactions before and as it is made: the accounts of the files picked taken in turn, each with the account it
// goes into and its choices, what importing it would do, and the results. Both views draw this one object and hold none
// of its rules.
import { importCounts, type ImportPlan, type Planned, transferCounts } from '../budget/changes';
import type { Budgets, BudgetView, Changed, OpenBudget, Problem } from '../budget/session';
import {
  type FileAccount,
  type ImportChoices,
  importChange,
  importPlan,
  importResults,
  rememberAccount,
  rememberedAccount,
  startingChoices,
} from './import';

/** The account of a file being asked about. */
export interface FileImportStep {
  file: FileAccount;
  /** Which one it is, from 1, and of how many. */
  number: number;
  of: number;
  /** The budget account it goes into; '' to skip it. */
  target: string;
  choices: ImportChoices;
  /** A date can't be read in the chosen order, so nothing can be imported. */
  unreadable: boolean;
  /** What each row would do. Empty when it is skipped or can't be read. */
  rows: Planned['rows'];
  /** How many of the rows would be imported. */
  count: number;
  /** How many are dated before the account's start and can be included, whether or not they are; 0 offers no choice. */
  beforeStart: number;
  /** It goes into an off-budget account, which leaves the categories out. */
  offBudget: boolean;
  /** `importFile` can go ahead. */
  ready: boolean;
}

export interface FileImportResult {
  label: string;
  /** The name of the account it went into; null when it was skipped. */
  into: string | null;
  lines: string[];
  /** The import's Undo; null when nothing was saved, or once it is undone. */
  undo: string | null;
}

export interface FileImportState {
  /** Null once every file is imported or skipped: the results are shown. */
  step: FileImportStep | null;
  /** Why the last try to import this one wasn't saved. */
  problem: Problem | null;
  results: readonly FileImportResult[];
}

interface FileImportHost {
  budget: Pick<OpenBudget, 'path' | 'view' | 'importPreview' | 'change' | 'undoOrRedo'>;
  watch: Budgets['watch'];
  /** Where this device remembers the account each bank's account went into; null when it keeps nothing. */
  store: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** The account a file starts in when none is remembered; '' to start on Skip. */
  fallback: (accounts: BudgetView['accounts']) => string;
  /** Told of each file imported, also when all of it had been imported before. Never of one skipped. */
  onImported: (file: FileAccount) => void;
}

/** The Undo of an import among the receipts of a change; null when the last of them is something else's. */
const undoIn = (told: Changed['told'], before: string | null) =>
  told.reduce<string | null>(
    (_, t) => (t.kind === 'recorded' && t.done === 'transactions-imported' ? (t.entry ?? null) : null),
    before,
  );

export function createFileImport(files: readonly FileAccount[], host: FileImportHost) {
  const { budget, store } = host;
  /** The view the state was worked out from: another one is a changed budget, previewed again. */
  let view = budget.view();
  /** What Import would write, as previewed. */
  let planned: { plan: ImportPlan; preview: Planned } | null = null;

  /** The step for these choices, in the budget as it is. */
  function stepFor(at: number, target: string, choices: ImportChoices): FileImportStep {
    const file = files[at];
    const { accounts, currency } = view;
    const plan = target ? importPlan(file.account, file.kind, choices, target, currency.locale, currency.digits) : null;
    const preview = plan && budget.importPreview(plan);
    planned = plan && preview && { plan, preview };
    const left =
      plan && preview?.canIncludeBeforeStart
        ? plan.includeBeforeStart
          ? budget.importPreview({ ...plan, includeBeforeStart: false })
          : preview
        : null;
    const rows = preview?.rows ?? [];
    return {
      file,
      number: at + 1,
      of: files.length,
      target,
      choices,
      unreadable: Boolean(target) && !plan,
      rows,
      count: rows.filter((r) => 'tx' in r.outcome).length,
      beforeStart: left?.rows.filter((r) => r.outcome.kind === 'before-start').length ?? 0,
      offBudget: accounts.find((a) => a.id === target)?.onBudget === false,
      ready: planned !== null,
    };
  }

  /** The step a file starts with; null past the last one. */
  function begin(at: number): FileImportStep | null {
    const file = files[at] as FileAccount | undefined;
    if (!file) {
      planned = null;
      return null;
    }
    const ids = view.accounts.map((a) => a.id);
    const remembered = store && rememberedAccount(store, budget.path, file.account, ids);
    return stepFor(at, remembered ?? host.fallback(view.accounts), startingChoices(file, view.currency.dateLocale));
  }

  let state: FileImportState = { step: begin(0), problem: null, results: [] };
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const set = (patch: Partial<FileImportState>) => {
    state = { ...state, ...patch };
    tell();
  };

  /** The state, worked out again if the budget changed since. */
  function get(): FileImportState {
    const now = budget.view();
    if (now === view) return state;
    view = now;
    const { step } = state;
    if (step) state = { ...state, step: stepFor(step.number - 1, step.target, step.choices) };
    return state;
  }

  const choose = (patch: { target?: string; choices?: ImportChoices }) => {
    const { step } = get();
    if (step) set({ step: stepFor(step.number - 1, patch.target ?? step.target, patch.choices ?? step.choices) });
  };
  const next = (step: FileImportStep, result: FileImportResult) => {
    view = budget.view();
    set({ step: begin(step.number), problem: null, results: [...state.results, result] });
  };

  /** Set while a change is being saved: it is shown once, with its result, and not on the way there. */
  let saving = false;
  /** Makes the change, and catches the Undo in its receipts. */
  function save(plan: ImportPlan) {
    let undo: string | null = null;
    const stop = host.watch((e) => {
      if (e.budget === budget.path) undo = undoIn(e.told, undo);
    });
    saving = true;
    try {
      const saved = budget.change(importChange(plan));
      return { saved, undo };
    } finally {
      saving = false;
      stop();
    }
  }

  return {
    get,
    /** Hears of every change to the state, and of the budget changing underneath it. */
    subscribe(listener: () => void) {
      const told = () => listener();
      listeners.add(told);
      const stop = host.watch(() => {
        if (!saving) told();
      });
      return () => {
        listeners.delete(told);
        stop();
      };
    },

    /** The budget account this one goes into; '' to skip it. */
    setTarget: (target: string) => choose({ target }),
    setChoices(patch: Partial<ImportChoices>) {
      const { step } = get();
      if (step) choose({ choices: { ...step.choices, ...patch } });
    },

    /** Imports this one and moves on to the next; stays, with the problem, when it can't be saved. */
    importFile() {
      const { step } = get();
      if (!step || !planned) return;
      const { plan, preview } = planned;
      const { accounts } = view;
      const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
      const counts = importCounts(preview);
      const { saved, undo } = save(plan);
      // Nothing new to import is no failure: desktop reports it as its results.
      if (!saved.saved && counts.imported > 0) return set({ problem: saved.problem });
      if (store) rememberAccount(store, budget.path, step.file.account, plan.accountId);
      host.onImported(step.file);
      next(step, {
        label: step.file.label,
        into: name(plan.accountId),
        lines: importResults(counts, Boolean(preview.startingBalance), transferCounts(preview, name)),
        undo,
      });
    },
    /** Leaves this one out and moves on to the next. */
    skip() {
      const { step } = get();
      if (step) next(step, { label: step.file.label, into: null, lines: [], undo: null });
    },
    /** Takes back an import in the results. */
    undo(result: FileImportResult) {
      if (!result.undo) return;
      budget.undoOrRedo(result.undo);
      const undone = { ...result, undo: null, lines: ['Import undone.'] };
      set({ results: state.results.map((r) => (r === result ? undone : r)) });
    },
  };
}
