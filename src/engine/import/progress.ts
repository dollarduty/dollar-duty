// What converting a new-YNAB plan reports while it runs: the stage it is on and how many of that stage's items are
// done, as Actual's import reports them (github.com/actualbudget/actual/packages/loot-core/src/server/importers/progress.ts and
// desktop-client's ImportProgress.tsx). The counts are the source's items, not estimates.
export type ImportStage = 'accounts' | 'categories' | 'payees' | 'transactions' | 'scheduled' | 'months' | 'checking';

export interface ImportProgress {
  stage: ImportStage;
  /** Items of this stage done so far, and the stage's total. */
  current: number;
  total: number;
  /** All item stages' done and total, for the progress bar. */
  overallCurrent: number;
  overallTotal: number;
}

/** The words for each stage, shared by the desktop and phone views so both say the same thing. */
export const IMPORT_STAGE_LABEL: Record<ImportStage, string> = {
  accounts: 'Importing accounts',
  categories: 'Importing categories',
  payees: 'Importing payees',
  transactions: 'Importing transactions',
  scheduled: 'Importing scheduled transactions',
  months: 'Importing monthly budgets',
  checking: 'Setting up',
};

/** The stage's sentence as one string, for tests and screen readers. */
export function importProgressText(progress: ImportProgress): string {
  const label = IMPORT_STAGE_LABEL[progress.stage];
  return progress.stage === 'checking' || progress.total === 0 ? `${label}…` : `${label} ${progress.current.toLocaleString()} of ${progress.total.toLocaleString()}…`;
}

/** How far the whole conversion is, 0 to 1. Never goes backwards. */
export function importProgressFraction(progress: ImportProgress): number {
  if (progress.overallTotal <= 0) return 0;
  return Math.max(0, Math.min(1, progress.overallCurrent / progress.overallTotal));
}

/** Thrown when a staged conversion is cancelled before it finishes; nothing was written. */
export class ImportCancelledError extends Error {
  constructor() {
    super('Import cancelled');
    this.name = 'ImportCancelledError';
  }
}
