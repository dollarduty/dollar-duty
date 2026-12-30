// Bringing a budget over from another app for an agent, as the import screens do: new YNAB (its plan, by token or as a
// .json file) and Actual Budget (its export zip). Read, checked and reported here, with nothing written; making the
// budget is the host's (Budgets.importBudget, which converts and checks it all again).
import {
  type AccountType,
  currencyCultureFor,
  currencyOf,
  desktopCulture,
  desktopCultureFor,
  roundAmount,
  type Rules,
} from '../budget/model';
import { budgetNameProblem } from '../budget/changes';
import type { ImportSource } from '../budget/session';
import {
  actualAccountType,
  actualToNynab,
  type FetchLike,
  getPlan,
  type ImportFile,
  importSource,
  listPlans,
  NotNynabError,
  nynabFormats,
  nynabName,
  nynabToBudgetStaged,
  readImportFile,
  usualRules,
  type YnabPlan,
} from '../import';
import { importWordsFor, NYNAB_IMPORT_WORDS as W } from '../words/nynab-import';
import { accountTypeOf } from './accounts-write';

export interface ImportInput {
  file: ImportFile;
  /** The new budget's name; the source's own by default. */
  name?: string;
  /** For an Actual budget: the currency's ISO code. Actual's export may name none. */
  currency?: string;
  /** "new-ynab" (default) or "ynab4": whose numbers a budget from new YNAB follows. */
  rules?: string;
  /** For an Actual budget, which keeps no account types: each account's type, by its name or id. */
  types?: unknown;
  /** This computer's language and region ("en-IN"). */
  language: string;
  today: string;
}

export interface ImportPreview {
  summary: string;
  /** Whether it can be imported: every account comes out as the source has it. */
  ok: boolean;
  problems: string[];
  from: string;
  name: string;
  rules: Rules;
  currency: string | null;
  /** The source names no currency and none was given: `currency` is only this computer's. */
  currencyGuessed: boolean;
  accounts: {
    name: string;
    id?: string;
    type?: AccountType;
    typeGuessed?: boolean;
    onBudget?: boolean;
    balance: number;
    transactions: number;
    ok: boolean;
  }[];
  counts: {
    accounts: number;
    categories: number;
    payees: number;
    transactions: number;
    schedules: number;
    months: number;
  };
  dropped: string[];
  changed: string[];
  /** Available to Budget beside the source's own figure for it, this month and the next. */
  toBudget: { month: string; source: number; ours: number }[];
  monthsThatDiffer: number;
  categoriesThatDiffer: { month: string; name: string; source: number; ours: number }[];
}

export interface PreparedImport {
  preview: ImportPreview;
  /** What Budgets.importBudget takes. */
  source: ImportSource;
}

/** The file's budget, told apart by what is in it; a file that can't be imported says what to do instead. */
export async function readImport(bytes: Uint8Array, name: string): Promise<ImportFile> {
  try {
    return await readImportFile(bytes, name);
  } catch (e) {
    // The engine's words point at the screens' choices; these are the command line's.
    if (e instanceof NotNynabError && e.spreadsheet) {
      throw new Error(
        'This is YNAB’s spreadsheet export (Export plan), which leaves out what an exact copy needs, such as account types, targets and scheduled transactions. Read the plan with a token instead: import --ynab --token-clipboard.',
      );
    }
    if (e instanceof NotNynabError && e.ynab4) {
      throw new Error(
        'This is a YNAB4 budget: there is nothing to import. Put its .ynab4 folder in Dropbox, let it finish syncing, then pick it with: use "<name, or its path in Dropbox>".',
      );
    }
    if (/\.(csv|qif|ofx|qfx|pdf|png|jpe?g)$/i.test(name))
      throw new Error(
        'This isn’t a budget to import whole. For a bank’s file or a picture, make the budget (create-budget, add-account) and add its rows: see guide.',
      );
    throw e;
  }
}

/** One new-YNAB plan whole, by its name (case ignored) or id; the only one when none is named. */
export async function readYnabPlan(token: string, plan: string | undefined, fetchFn: FetchLike): Promise<ImportFile> {
  const plans = await listPlans(token, fetchFn);
  if (!plans.length) throw new Error(W.noPlans);
  const wanted = plan?.trim().toLowerCase();
  const found =
    wanted === undefined
      ? plans
      : plans.filter((p) => p.id.toLowerCase() === wanted || p.name.trim().toLowerCase() === wanted);
  const list = (all: YnabPlan[]) => all.map((p) => `${p.name} (${p.id})`).join(', ');
  if (!found.length) throw new Error(`No YNAB plan “${plan}”. There are: ${list(plans)}.`);
  if (found.length > 1) throw new Error(`Which YNAB plan? Pass --plan with a name or id: ${list(found)}.`);
  return { plan: await getPlan(token, found[0].id, fetchFn) };
}

/** The rules a typed --rules names. */
export function rulesOf(text: string): Rules {
  const k = text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (k === 'ynab4') return 'ynab4';
  if (k === 'newynab' || k === 'nynab') return 'nynab';
  throw new Error(`Rules must be ynab4 or new-ynab: ${text}`);
}

/** The types given for an Actual budget's accounts, by the account's id. */
function typesOf(accounts: readonly { id: string; name: string }[], given: unknown): Record<string, AccountType> {
  if (given === undefined) return {};
  if (!given || typeof given !== 'object' || Array.isArray(given))
    throw new Error('Account types must be a JSON object: {"<account>": "credit-card"}.');
  const out: Record<string, AccountType> = {};
  for (const [key, kind] of Object.entries(given)) {
    const wanted = key.trim().toLowerCase();
    const byId = accounts.filter((a) => a.id.toLowerCase() === wanted);
    const found = byId.length ? byId : accounts.filter((a) => a.name.trim().toLowerCase() === wanted);
    if (!found.length)
      throw new Error(`No account “${key}” in this budget. There are: ${accounts.map((a) => a.name).join(', ')}.`);
    if (found.length > 1)
      throw new Error(`More than one account is called “${key}”: use its id (${found.map((a) => a.id).join(', ')}).`);
    if (Object.hasOwn(out, found[0].id)) throw new Error(`“${found[0].name}” is given a type twice.`);
    out[found[0].id] = accountTypeOf(String(kind));
  }
  return out;
}

/** What the import would make, worked out and checked, and what to hand Budgets.importBudget. Writes nothing. */
export async function prepareImport(input: ImportInput): Promise<PreparedImport> {
  const { actual, plan } = input.file;
  if (plan && input.types !== undefined)
    throw new Error('--types is for an Actual budget: YNAB says what type each account is.');
  if (plan && input.currency !== undefined)
    throw new Error('--currency is for an Actual budget: a YNAB plan names its own.');
  if (actual && input.rules !== undefined) throw new Error('--rules is for a budget from nYNAB.');
  const types = actual ? typesOf(actual.accounts, input.types) : {};
  const budget = plan ?? actualToNynab(actual, input.today, types);
  const rules = input.rules === undefined ? usualRules(budget) : rulesOf(input.rules);

  const suggested = nynabFormats(budget, input.language);
  let formats = suggested.formats;
  if (input.currency !== undefined) {
    const iso = input.currency.trim().toUpperCase();
    const near = desktopCultureFor(input.language).name;
    const culture = currencyCultureFor(iso, [near]);
    if (!culture) throw new Error(`YNAB4 has no currency ${iso}.`);
    formats = { currencyLocale: culture.name, dateLocale: formats?.dateLocale ?? near };
  }
  // The source's own look, unless another currency was named.
  const look = formats === suggested.formats ? (suggested.look ?? undefined) : undefined;
  if (!formats)
    throw new Error(
      `${W.preview.currencyUnsupported(suggested.currency)}${actual ? ' Pass --currency to choose another.' : ''}`,
    );

  const name = (input.name ?? nynabName(budget).replace(/[\\/:*?"<>|~]/g, '-')).trim();
  const nameProblem = budgetNameProblem(name);
  if (nameProblem) throw new Error(`${nameProblem}. Pass --name to choose another.`);

  const { report } = await nynabToBudgetStaged(budget, formats, input.today, rules);
  const iso = desktopCulture(formats.currencyLocale)?.iso ?? null;
  const currency = currencyOf(formats.currencyLocale, iso ?? suggested.currency, formats.dateLocale, look);
  const money = (n: number) => currency.format(currency.sign(n) === 0 ? 0 : n);
  const words = importWordsFor(budget.from?.app);
  const currencyGuessed = !!actual && !actual.preferences.currencyCode && input.currency === undefined;

  const preview: ImportPreview = {
    summary: '',
    ok: report.ok,
    problems: report.problems,
    from: words.app,
    name,
    rules,
    currency: iso,
    currencyGuessed,
    accounts: report.accounts.map((a, i) => {
      // The report lists the accounts in the export's order.
      const theirs = actual?.accounts[i];
      return {
        name: a.name,
        ...(theirs && {
          id: theirs.id,
          type: types[theirs.id] ?? actualAccountType(theirs.offBudget),
          typeGuessed: !types[theirs.id],
          onBudget: !theirs.offBudget,
        }),
        balance: roundAmount(a.ours.cleared + a.ours.uncleared, currency.digits),
        transactions: a.ours.transactions,
        ok: a.ok,
      };
    }),
    counts: report.counts,
    dropped: report.dropped,
    changed: report.changed,
    toBudget: report.walks.map(({ month, source, ours }) => ({ month, source, ours })),
    monthsThatDiffer: report.months.length,
    categoriesThatDiffer: report.categories,
  };

  const lines = [
    `From ${words.app}: “${name}”, ${W.preview.counts(report.counts)}`,
    `Money: ${iso ?? formats.currencyLocale}${currencyGuessed ? ' (a guess: Actual’s export names no currency; pass --currency <ISO>)' : ''}.${plan ? ` Numbers: ${rules === 'nynab' ? 'nYNAB’s' : 'YNAB4’s'} (--rules).` : ''}`,
    'Accounts:',
    ...preview.accounts.map(
      (a) =>
        `  ${a.name}: ${money(a.balance)}, ${a.transactions} transactions${a.type ? `, ${a.type}${a.typeGuessed ? ' (a guess)' : ''}, ${a.onBudget ? 'on' : 'off'} budget` : ''}${a.ok ? '' : ` — differs from ${words.app}`}`,
    ),
  ];
  const guessed = preview.accounts.filter((a) => a.typeGuessed).length;
  if (guessed)
    lines.push(
      `Actual doesn’t say what type an account is: ${guessed} of ${preview.accounts.length} are guesses. Set them with --types '{"<account>": "credit-card"}'.`,
    );
  if (report.problems.length) lines.push(`${W.preview.problems}:`, ...report.problems.map((p) => `  ${p}`));
  // As the screens offer it (ReviewState.instead): only once it is known to work.
  if (!report.ok && rules === 'nynab') {
    const other = await nynabToBudgetStaged(budget, formats, input.today, 'ynab4').catch(() => null);
    if (other?.report.ok)
      lines.push('nYNAB’s own numbers can’t be kept for this plan. It can be imported on YNAB4’s: pass --rules ynab4.');
  }
  if (report.dropped.length) lines.push(`${W.preview.dropped}:`, ...report.dropped.map((d) => `  ${d}`));
  if (report.changed.length) lines.push(`${W.preview.changed}:`, ...report.changed.map((c) => `  ${c}`));
  if (report.months.length || report.categories.length) {
    lines.push(
      `${words.differenceTitle(report.months.length, report.counts.months, report.categories.length)}. ${words.differenceBody}`,
    );
    lines.push(
      ...preview.toBudget.map((w) => `  ${w.month}: ${money(w.source)} in ${words.app}, ${money(w.ours)} here`),
    );
  }
  preview.summary = lines.join('\n');
  return { preview, source: importSource({ name, budget, formats, rules, ...(look && { look }) }) };
}
