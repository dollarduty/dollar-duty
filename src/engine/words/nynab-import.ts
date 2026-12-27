// What both screens say when a budget is brought over from new YNAB or Actual Budget (desktop ImportBudget.tsx and phone
// sheets/pickers/import-budget.tsx), so both views use the same words: the source choice, each source's step, the review, what differs,
// and the short note on the phone after an import on YNAB 4's rules.
import { accountsMatchBody, accountsMatchTitle, type ImportTour, sourceApp } from './import-tour';

export const NYNAB_IMPORT_WORDS = {
  title: 'Import budget',
  lead: 'Where is your budget now?',
  sources: {
    ynab: { title: 'YNAB', note: 'Read your plan straight from your account' },
    actual: { title: 'Actual Budget', note: 'Use its exported .zip file' },
    ynab4: { title: 'YNAB4', note: 'Nothing to import: open it from Dropbox' },
  },
  /** Each source's own step. */
  step: {
    ynab: 'Import from YNAB',
    file: 'Import from a YNAB file',
    actual: 'Import from Actual Budget',
  },
  /** Beside the message a YNAB 4 budget chosen as a file gets. */
  openYnab4: 'Open a YNAB4 budget',
  steps: {
    openBefore: 'Open ',
    developerSettings: 'YNAB’s Developer Settings ↗',
    openAfter: '.',
    newToken: 'Choose New Token, then Generate.',
    copyToken: 'Copy the full token at the top of the page, not the shortened one in the list, and paste it here.',
  },
  tokenLabel: 'YNAB access token',
  tokenPlaceholder: 'Paste your access token',
  findPlans: 'Continue',
  reading: 'Reading…',
  tokenNote: 'The token goes only to YNAB and is forgotten once your plan is read.',
  useFile: 'Use a .json file instead',
  fileHelp: {
    actual: 'In Actual, open Settings and choose Export data. Then add the .zip file here.',
    file: 'Add a YNAB plan saved as a .json file. YNAB’s own “Export plan” spreadsheet won’t work.',
  },
  chooseFile: 'Choose File…',
  dropFile: 'or drop it here',
  noPlans: 'This YNAB account has no plans.',
  choosePlan: 'Choose the plan to import',
  changed: (date: string) => `Changed ${date}`,
  preview: {
    heading: (plan: string) => `Import “${plan}”`,
    name: 'Name',
    counts: (c: {
      accounts: number;
      categories: number;
      payees: number;
      transactions: number;
      schedules: number;
      months: number;
    }) =>
      `${c.accounts} accounts, ${c.categories} categories, ${c.payees} payees, ${c.transactions.toLocaleString()} transactions, ${c.schedules} scheduled, ${c.months} ${c.months === 1 ? 'month' : 'months'} budgeted.`,
    /** Beside the accounts' own line, so without them. */
    brings: (c: { categories: number; transactions: number; schedules: number }) =>
      `${c.transactions.toLocaleString()} transactions, ${c.categories} categories, ${c.schedules} scheduled.`,
    account: 'Account',
    typeOf: (account: string) => `Type of ${account}`,
    typesNote: 'Actual doesn’t say what type each account is, so check these. On or off budget stays as it is.',
    cleared: 'Cleared',
    uncleared: 'Uncleared',
    transactions: 'Transactions',
    differs: 'Differs here',
    problems: 'Can’t import this budget',
    dropped: 'Left out (YNAB4 has no place for them)',
    changed: 'Carried as YNAB4 can hold them',
    here: 'here',
    hereColumn: 'Here',
    importButton: 'Import budget',
    checking: 'Checking…',
    /** The review's rows, each opening to its details. */
    accountsRow: 'Accounts',
    accountsSame: (n: number) => (n === 1 ? 'Matches' : `All ${n} match`),
    accountsDiffer: (n: number) => (n === 1 ? '1 differs' : `${n} differ`),
    formatsRow: 'Money and dates',
    droppedRow: 'Left out',
    changedRow: 'Changed to fit',
    kinds: (n: number) => (n === 1 ? '1 thing' : `${n} things`),
    monthsDiffer: (n: number, total: number) => `${n} of ${total} ${total === 1 ? 'month' : 'months'}`,
    categoriesDiffer: (n: number) => (n === 1 ? '1 category' : `${n} categories`),
    currencyUnsupported: (iso: string) =>
      `YNAB4 has no format for this budget’s currency (${iso}), so it can’t be imported.`,
  },
  progress: {
    preparing: 'Preparing import…',
    writing: 'Writing your budget to Dropbox…',
    opening: 'Opening your budget…',
    nothingYet: 'Nothing has been written yet.',
  },
  note: {
    done: 'Done',
  },
} as const;

/** What the screens say that depends on the app the budget comes from: YNAB, unless told another. */
export function importWordsFor(source?: 'Actual') {
  const { name: app, unbudgeted } = sourceApp(source);
  return {
    app,
    /** What the review opens with, once every account came out right. */
    match: (accounts: number) =>
      accounts === 1 ? `Your account matches ${app}` : `All ${accounts} accounts match ${app}`,
    differsRow: `Different from ${app}`,
    differenceTitle: (months: number, totalMonths: number, categories: number) =>
      `To be Budgeted differs from ${app}’s ${unbudgeted} in ${months} of ${totalMonths} ${totalMonths === 1 ? 'month' : 'months'}${categories > 0 ? `, and ${categories} category balances differ` : ''}`,
    differenceBody:
      source === 'Actual'
        ? 'The two count differently: Actual leaves out money held for later and transactions with no category, and YNAB4 counts both. Account and category balances are the same either way.'
        : 'The two count differently: YNAB takes what you assigned in later months from this month and YNAB4 doesn’t, YNAB4 has no credit card payment categories, and overspending carries over as YNAB4 carries it. Account balances are the same either way.',
    footer: `Makes a new budget in your Dropbox. Nothing changes in ${app}.`,
    keepOpen: 'Keep this page open until the budget opens.',
    noteTitle: accountsMatchTitle(source),
  };
}

/** The short explanation where the phone lands after an import on YNAB 4's rules. */
export function importNoteLines(tour: ImportTour, differs: (walk: ImportTour['walks'][number]) => boolean): string[] {
  const { name: app, unbudgeted } = sourceApp(tour.app);
  const lines = [accountsMatchBody(tour.accounts, tour.app)];
  const walk = tour.walks[0];
  if (walk) {
    lines.push(
      differs(walk)
        ? `Available to Budget differs from ${app}’s ${unbudgeted}. ${importWordsFor(tour.app).differenceBody}`
        : `Available to Budget is the same as ${app}’s ${unbudgeted}.`,
    );
  }
  return lines;
}
