// An import before it is made: the budget converted and checked, the choices that change it, and the import itself, which
// converts and checks once more. Both views draw this one object and hold none of its rules.
import { type AccountType, currencyOf } from '../budget/model';
import { budgetNameProblem } from '../budget/changes';
import type { ImportSource } from '../budget/session';
import { desktopCulture } from '../core/desktop-cultures';
import type { Rules } from '../core/math';
import type { NumberLook } from '../core/number-look';
import type { ImportFormats, NynabBudget } from '../core/nynab-types';
import { actualToNynab } from './actual-convert';
import type { ImportFile } from './import-file';
import { importSource, nynabFormats, nynabName, nynabToBudgetStaged } from './nynab';
import type { Converted } from './nynab-report';
import { ImportCancelledError, type ImportProgress } from './progress';

type Formats = ImportFormats & { look: NumberLook };

export interface ReviewState {
  /** Null when the budget's currency has no format here: nothing can be imported. */
  formats: ImportFormats | null;
  look: NumberLook | null;
  name: string;
  /** The types chosen for an Actual budget's accounts, by their ids there. */
  types: Readonly<Record<string, AccountType>>;
  /**
   * Whose numbers it keeps. A new YNAB plan keeps new YNAB's exactly (the import checks every month), asked of nobody:
   * figures that differ from the ones they left would not be trusted. Actual's are YNAB 4's.
   */
  rules: Rules;
  /** New YNAB's numbers can't be kept for this plan, but YNAB 4's can be used. */
  instead: boolean;
  /** The budget converted for these choices; null while it is being converted. */
  made: Converted | null;
  /** The last conversion, kept while another choice is converted, for what no choice changes: the accounts. */
  shown: Converted | null;
  progress: ImportProgress | null;
  /** Why the budget can't be read, and why the last try to import it failed. */
  error: unknown;
  failure: unknown;
  /** The import under way. From `writing` on it can't be stopped. */
  importing: { phase: 'converting' | 'writing' | 'opening'; progress: ImportProgress | null } | null;
}

export type ImportReview = ReturnType<typeof createImportReview>;

export function createImportReview(file: ImportFile, today: string, language: string) {
  // An Actual budget is converted here with every account's type as Actual gives it, on budget or off: the types chosen
  // change no figure, so they are put in as it is imported.
  const source: NynabBudget = file.plan ?? actualToNynab(file.actual, today);
  const suggested = nynabFormats(source, language);
  let state: ReviewState = {
    formats: suggested.formats,
    look: suggested.look,
    name: nynabName(source).replace(/[\\/:*?"<>|~]/g, '-'),
    types: {},
    rules: source.from ? 'ynab4' : 'nynab',
    instead: false,
    made: null,
    shown: null,
    progress: null,
    error: null,
    failure: null,
    importing: null,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ReviewState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  let converting: AbortController | null = null;
  let importing: AbortController | null = null;
  /** Converts the budget for the choices as they are, in stages, dropping a conversion for earlier ones. */
  async function convert() {
    converting?.abort();
    const { formats, rules } = state;
    if (!formats) return;
    const ac = new AbortController();
    converting = ac;
    const { signal } = ac;
    set({ made: null, progress: null, error: null, instead: false });
    try {
      const made = await nynabToBudgetStaged(source, formats, today, rules, {
        signal,
        onProgress: (progress) => signal.aborted || set({ progress }),
      });
      if (signal.aborted) return;
      set({ made, shown: made, progress: null });
      if (rules !== 'nynab' || made.report.ok) return;
      // Refused on new YNAB's numbers: see whether YNAB 4's would do, before offering them.
      const other = await nynabToBudgetStaged(source, formats, today, 'ynab4', { signal }).catch(() => null);
      if (!signal.aborted && other) set({ instead: other.report.ok });
    } catch (error) {
      if (!signal.aborted && !(error instanceof ImportCancelledError)) set({ progress: null, error });
    }
  }

  return {
    source,
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Starts converting; what it gives back stops everything. */
    start() {
      void convert();
      return this.stop;
    },
    stop() {
      converting?.abort();
      importing?.abort();
    },

    /** The budget's currency: a chosen format's own when the export names none (Actual's). */
    iso: () =>
      (file.actual && state.formats && desktopCulture(state.formats.currencyLocale)?.iso) || suggested.currency,
    /** The currency its money is shown in. Only when there are formats. */
    currency(formats: ImportFormats) {
      return currencyOf(formats.currencyLocale, this.iso(), formats.dateLocale, state.look ?? undefined);
    },
    /** Why the name can't be used, and whether the import can go ahead. */
    nameProblem: () => budgetNameProblem(state.name),
    ready: () => !state.importing && budgetNameProblem(state.name) === null && state.made?.report.ok === true,

    setName: (name: string) => set({ name, failure: null }),
    setType: (accountId: string, type: AccountType) => set({ types: { ...state.types, [accountId]: type } }),
    setRules(rules: Rules) {
      set({ rules });
      void convert();
    },
    /** Only a change of YNAB 4's culture changes what is made; how Dollar Duty shows money doesn't, so the conversion stays. */
    setFormats({ currencyLocale, dateLocale, look }: Formats) {
      const same = currencyLocale === state.formats?.currencyLocale && dateLocale === state.formats?.dateLocale;
      set({ look });
      if (same) return;
      set({ formats: { currencyLocale, dateLocale } });
      void convert();
    },

    /**
     * Imports it. It converts once more, so a slow plan says what it is doing and can be stopped before anything is
     * written. `onWriting`: from here it can't be left until it is done. `open` shows the new budget.
     */
    async run(host: {
      write: (source: ImportSource) => Promise<string>;
      onWriting: (writing: boolean) => void;
      open: (path: string, made: Converted) => void | Promise<void>;
    }) {
      const { formats, look, name, rules, types } = state;
      if (!formats || !this.ready()) return;
      const ac = new AbortController();
      importing = ac;
      set({ failure: null, importing: { phase: 'converting', progress: null } });
      const at = (phase: 'writing' | 'opening') =>
        set({ importing: { phase, progress: state.importing?.progress ?? null } });
      try {
        const budget = file.actual ? actualToNynab(file.actual, today, types) : source;
        const fresh = await nynabToBudgetStaged(budget, formats, today, rules, {
          signal: ac.signal,
          onProgress: (progress) => set({ importing: { phase: 'converting', progress } }),
        });
        if (!fresh.report.ok) throw new Error(fresh.report.problems.join(' '));
        host.onWriting(true);
        at('writing');
        const path = await host.write(importSource({ name, budget, formats, rules, look: look ?? undefined }));
        at('opening');
        await host.open(path, fresh);
      } catch (failure) {
        host.onWriting(false);
        importing = null;
        set({ importing: null, ...(!(failure instanceof ImportCancelledError) && { failure }) });
      }
    },
  };
}
