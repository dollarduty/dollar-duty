// The commands about this computer and its budgets, rather than what is in one: signing in, the assistants' skill, and
// listing, choosing, making and importing budgets. The rest are engine/agent's.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createNodeEnv } from '../adapters/node';
import {
  guide,
  newBudgetSettings,
  pluginGuide,
  prepareImport,
  readImport,
  readYnabPlan,
  rulesOf,
} from '../engine/agent';
import { dayAt } from '../engine/budget/model';
import { type Options, required } from './args';
import { readClipboard, tokenFrom } from './clipboard';
import { dropboxFolder } from './folder';
import {
  budgetNamed,
  hasBudget,
  hostFor,
  listBudgets,
  MUSE_CONNECTOR,
  type NodeFetch,
  savedBudget,
  savedConnector,
  savedFolder,
  savedPlanFile,
  savedToWords,
  saveBudget,
  savePlan,
  saveStorage,
} from './host';
import { pluginFiles, pluginFolder } from './plugins';
import { installSkill, nodeProblem, RUN, skillHomes, skillText } from './setup';
import { browserIsElsewhere, browserSignIn, finishSignIn, startSignIn } from './sign-in';

/** One run of the command line, as its own commands need it. */
export interface Session {
  command: string;
  /** What follows the command, options aside. */
  rest: string[];
  options: Options;
  state: string;
  /** The budget folder this command works on: --folder's, or the remembered one. Without it, Dropbox. */
  folder?: string;
  /** Said by setup when --folder was taken to mean another folder than the one typed. */
  note?: string;
  fetch?: NodeFetch;
  json: boolean;
  dryRun: boolean;
  out(text: string): void;
  readStdin(): Promise<string>;
  /** This computer's clipboard. */
  clipboard?: () => string;
  /** Where an assistant's connector is looked for: Muse's. */
  connectorAt?: string;
}

const asJson = (value: unknown) => JSON.stringify(value, null, 2);
const textOf = (options: Options, name: string) => (options[name] === undefined ? undefined : String(options[name]));

/**
 * Signs this command line in to Dropbox by pasting a code (sign-in --paste): for a computer whose browser can't reach
 * this one, such as over SSH. Dropbox shows the code and the person pastes it here.
 */
async function pasteSignIn(state: string, appKey: string): Promise<void> {
  const { dropbox } = createNodeEnv({ state: resolve(state) });
  const { url, verifier } = await dropbox.beginSignIn(appKey);
  console.log(`Open this page, allow Dollar Duty, and paste the code Dropbox shows:\n\n  ${url}\n`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const code = (await prompt.question('Code: ')).trim();
  prompt.close();
  await dropbox.finishSignIn({ code, verifier, appKey });
  console.log(`Signed in as ${await dropbox.email()}.`);
}

function appKey(options: Options): string {
  const key = String(options['app-key'] ?? import.meta.env.VITE_DROPBOX_APP_KEY ?? '');
  if (!key) throw new Error('No Dropbox app key: pass --app-key, or set VITE_DROPBOX_APP_KEY in .env');
  return key;
}

/**
 * After a sign-in, commands go back to Dropbox from a remembered folder or connector. The budget picked there stays picked only
 * when Dropbox has it too.
 */
async function backToDropbox({ state, fetch, out }: Session): Promise<void> {
  const folder = savedFolder(state);
  const connector = savedConnector(state);
  if (folder === undefined && connector === undefined) return;
  saveStorage(state, {});
  const current = savedBudget(state);
  if (current) {
    let there = false;
    try {
      there = await hasBudget(hostFor({ state, fetch }).budgets, current);
    } catch {
      // Dropbox could not be listed: the budget is forgotten, to be picked again.
    }
    if (!there) saveBudget(state, undefined);
  }
  out(`Commands now use Dropbox, not ${folder === undefined ? `the connector ${connector}` : `the folder ${folder}`}.`);
}

/**
 * Keeps `path` as the budget commands use. False, keeping nothing, when it is in a folder given for this command alone
 * while another is remembered.
 */
function pick({ state, folder }: Session, path: string): boolean {
  const kept = savedFolder(state);
  if (kept !== undefined && folder !== kept) return false;
  saveBudget(state, path);
  return true;
}

const picked = (session: Session, path: string) =>
  pick(session, path)
    ? 'Commands now use it.'
    : `It is in ${session.folder}, given for this command only: commands still use ${savedFolder(session.state)}.`;

/** Signs in; false when it only printed the page to open, and the person's code is still to come. */
async function signIn(session: Session): Promise<boolean> {
  const done = await signInToDropbox(session);
  if (done) await backToDropbox(session);
  return done;
}

async function signInToDropbox({ command, options, state, fetch, json, out }: Session): Promise<boolean> {
  const { dropbox: signing } = createNodeEnv({ state: resolve(state), fetch });
  if (options.start || (options.finish === undefined && !options.paste && browserIsElsewhere())) {
    const url = await startSignIn({ dropbox: signing, appKey: appKey(options), state });
    out(
      json
        ? JSON.stringify({ url }, null, 2)
        : `Open this page and allow Dollar Duty:\n\n  ${url}\n\nDropbox then shows a one-time sign-in code. It works once, for a few minutes, and only with the sign-in started here.\nThen run, by itself: ${RUN} ${command} --finish <code>`,
    );
    return false;
  }
  if (options.finish !== undefined) {
    await finishSignIn({ dropbox: signing, code: required(String(options.finish), 'code'), state });
    out(`Signed in to Dropbox as ${await signing.email()}.`);
    return true;
  }
  if (options.paste) {
    await pasteSignIn(state, appKey(options));
    return true;
  }
  const { dropbox } = createNodeEnv({ state: resolve(state) });
  await browserSignIn({
    dropbox,
    appKey: appKey(options),
    log: out,
    command: command === 'sign-in' ? 'sign-in' : 'setup',
  });
  out(`Signed in to Dropbox as ${await dropbox.email()}.`);
  return true;
}

/**
 * `duty setup`: signs in to Dropbox when it isn't, or with --folder takes a budget folder on this disk, or with --connector
 * an assistant's own Dropbox connector (in Muse, without being asked), and remembers it;
 * gives the assistants on this computer the skill, and says what is next. Safe to run again: each step it finds done is
 * skipped. When the person's browser is on another computer it stops after printing the page to open; --finish <code>
 * does the rest.
 */
async function setup(session: Session): Promise<void> {
  const { options, state, fetch, out } = session;
  const tooOld = nodeProblem();
  if (tooOld) throw new Error(tooOld);
  if (options.folder !== undefined && options.connector !== undefined)
    throw new Error('Give --folder or --connector, not both.');
  const kept = savedFolder(state);
  const keptConnector = savedConnector(state);
  const connectorAt = session.connectorAt ?? MUSE_CONNECTOR;
  // Asking to sign in is asking for Dropbox, whatever folder is remembered.
  const signingIn = Boolean(options.start || options.paste) || options.finish !== undefined;
  let folder: string | undefined;
  let connector: string | undefined;
  if (options.connector !== undefined)
    connector = options.connector === true ? connectorAt : resolve(String(options.connector));
  else if (options.folder === true) {
    const found = dropboxFolder();
    folder = found.folder;
    out(`Found your ${found.account} Dropbox folder: ${folder}`);
  } else if (options.folder !== undefined) {
    folder = session.folder;
    if (session.note) out(session.note);
  } else if (!signingIn) {
    folder = kept;
    connector = keptConnector;
    // Muse's network refuses a sign-in of duty's own, so plain `setup` there takes its connector.
    if (folder === undefined && connector === undefined && existsSync(connectorAt)) {
      if (!createNodeEnv({ state: resolve(state) }).dropbox.signedIn()) connector = connectorAt;
    }
  }
  if (folder === undefined && connector === undefined) {
    const { dropbox } = createNodeEnv({ state: resolve(state) });
    if (dropbox.signedIn() && !(signingIn && (kept ?? keptConnector) !== undefined))
      out(`Signed in to Dropbox as ${await dropbox.email()}.`);
    else if (!(await signIn(session))) return;
  }
  const homes = skillHomes();
  const skills = installSkill(homes);
  out(
    skills.length
      ? `Gave the Dollar Duty skill to: ${skills.join(', ')}. Start a new chat for your assistant to see it.`
      : `No Claude Code or Codex found; for another assistant, give it the text of: ${RUN} skill`,
  );
  const { budgets } = hostFor({ state, folder, connector, fetch });
  // Not `kept`, when the sign-in above has cleared it.
  const before = savedFolder(state) ?? savedConnector(state);
  if (folder !== undefined) {
    saveStorage(state, { folder });
    out(
      folder === before
        ? `Commands use the budget folder ${folder}. For another folder: ${RUN} setup --folder <dir>. For Dropbox: ${RUN} sign-in`
        : `Commands now use the budget folder ${folder}, with no --folder needed. Let it finish syncing before you first use the budget from another computer.`,
    );
  }
  // Through a connector, listing them is what shows it works: it is remembered only then.
  const all = await listBudgets(budgets);
  if (connector !== undefined) {
    saveStorage(state, { connector });
    out(`Commands use the Dropbox connector ${connector}, with no sign-in here. For a sign-in instead: ${RUN} sign-in`);
  }
  let current = savedBudget(state);
  // A budget picked in another storage and not in this one would leave every command looking for it.
  if (current && (folder ?? connector) !== before && !(await hasBudget(budgets, current))) {
    saveBudget(state, undefined);
    current = null;
  }
  if (!all.length)
    out(
      `No budgets yet. Next: ${RUN} guide, then bring one over from nYNAB or Actual Budget (import), or start one: ${RUN} create-budget "<name>" --currency <ISO code>`,
    );
  else if (all.length === 1 || current) {
    const chosen = current ?? all[0].path;
    if (!current) saveBudget(state, chosen);
    out(`Commands use ${chosen}. Next: ${RUN} guide`);
  } else out(`Budgets: ${all.map((b) => b.name).join(', ')}. Next: ${RUN} use "<name>"`);
}

/** The file to import, or with --ynab the plan as YNAB's API gives it. */
async function importedFile(session: Session): Promise<Awaited<ReturnType<typeof readImport>>> {
  const { options, rest } = session;
  const text = (name: string) => textOf(options, name);
  const path = rest.join(' ').trim();
  if (options.ynab) {
    if (path) throw new Error('Give a file or --ynab, not both.');
    const clipboard = Boolean(options['token-clipboard']);
    if (clipboard && text('token-file') !== undefined)
      throw new Error('Give --token-clipboard or --token-file, not both.');
    const from = clipboard
      ? ''
      : required(
          text('token-file'),
          '--token-clipboard (the person has just copied their YNAB access token), or --token-file <file|->',
        );
    const token = clipboard
      ? tokenFrom((session.clipboard ?? readClipboard)())
      : from === '-'
        ? await session.readStdin()
        : readFileSync(resolve(from), 'utf8');
    return readYnabPlan(token, text('plan'), session.fetch ?? fetch);
  }
  if (options['token-clipboard'] || text('token-file') !== undefined || text('plan') !== undefined)
    throw new Error('--token-clipboard, --token-file and --plan go with --ynab.');
  const at = resolve(required(path, 'file to import (or --ynab --token-clipboard)'));
  // A YNAB 4 budget is a folder: named as one, not failed on as a file that can't be read.
  return readImport(/\.ynab4$/i.test(at) ? new Uint8Array() : new Uint8Array(readFileSync(at)), basename(at));
}

/** The accounts' types, given as JSON or a file of it, which saves quoting the accounts' names for a shell. */
function accountTypes(given: string | undefined): unknown {
  if (given === undefined) return undefined;
  try {
    return JSON.parse(given.trim().startsWith('{') ? given : readFileSync(resolve(given), 'utf8'));
  } catch (e) {
    throw new Error(`--types needs JSON, or a file of it: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function importBudget(session: Session): Promise<void> {
  const { options, state, folder, json, dryRun, out } = session;
  const text = (name: string) => textOf(options, name);
  const file = await importedFile(session);
  const { preview, source } = await prepareImport({
    file,
    name: text('name'),
    currency: text('currency'),
    rules: text('rules'),
    types: accountTypes(text('types')),
    language: Intl.DateTimeFormat().resolvedOptions().locale,
    today: dayAt(Date.now()),
  });
  if (dryRun) {
    const savedPlan = options.ynab && preview.ok ? savePlan(state, file.plan) : undefined;
    const next = savedPlan
      ? `The plan is kept in ${savedPlan} until it is imported: the token isn’t needed again. Next: show the person this and wait for their yes, then run, with the same --name and --rules: ${RUN} import "${savedPlan}"`
      : 'Next: show the person this and wait for their yes, then run it again without --dry-run.';
    out(
      json
        ? asJson({ ...preview, dryRun: true, ...(savedPlan && { savedPlan }) })
        : `Dry run, no budget made.\n${preview.summary}${preview.ok ? `\n${next}` : ''}`,
    );
    return;
  }
  if (!preview.ok) throw new Error(`Nothing was imported.\n${preview.summary}`);
  const { budgets } = hostFor({ state, folder, fetch: session.fetch });
  const made = await budgets.importBudget(source);
  rmSync(savedPlanFile(state), { force: true });
  const now = picked(session, made);
  out(
    json
      ? asJson({ ...preview, path: made, ...(folder !== undefined && { savedTo: folder }) })
      : [
          `Imported to ${made}. ${now} Nothing changed in ${preview.from}.`,
          ...(folder === undefined ? [] : [savedToWords(folder)]),
          preview.summary,
        ].join('\n'),
  );
}

async function budgets({ state, folder, fetch, json, out }: Session): Promise<void> {
  const { budgets: here } = hostFor({ state, folder, fetch });
  const all = await listBudgets(here);
  const current = savedBudget(state);
  if (json)
    out(
      asJson({
        budgets: all.map((b) => ({ name: b.name, path: b.path, edited: b.edited, current: b.path === current })),
      }),
    );
  else
    out(
      all.length
        ? all.map((b) => `${b.path === current ? '* ' : '  '}${b.name}  (${b.path})`).join('\n')
        : `No budgets yet. Make one: ${RUN} create-budget "<name>" --currency <ISO code>`,
    );
}

async function use(session: Session): Promise<void> {
  const { rest, state, folder, fetch, out } = session;
  const name = required(rest.join(' ').trim(), 'budget name');
  const path = await budgetNamed(hostFor({ state, folder, fetch }).budgets, name);
  out(pick(session, path) ? `Commands now use ${path}.` : `Not changed. ${path}: ${picked(session, path)}`);
}

async function createBudget(session: Session): Promise<void> {
  const { rest, options, state, folder, fetch, json, dryRun, out } = session;
  const { budgets: here } = hostFor({ state, folder, fetch });
  const name = required(rest.join(' ').trim(), 'name for the new budget');
  if (options.type !== undefined)
    throw new Error(
      'create-budget takes no --type: every budget starts with the same categories, which can then be changed.',
    );
  const settings = newBudgetSettings({
    language: Intl.DateTimeFormat().resolvedOptions().locale,
    ...(options.currency !== undefined && { currency: String(options.currency) }),
  });
  // The rules asked for; else YNAB 4's, or new YNAB's when a budget here is on them, as in the app.
  const current = savedBudget(state);
  const inUse = current && (await listBudgets(here)).some((b) => b.path === current) ? current : '';
  const asked = textOf(options, 'rules');
  const rules = asked === undefined ? await here.newBudgetRules(inUse) : rulesOf(asked);
  const about = `${rules === 'nynab' ? 'nYNAB’s' : 'YNAB4’s'} numbers, money as ${settings.currencyLocale}, dates as ${settings.dateLocale}`;
  if (dryRun) {
    out(`Dry run: would create the budget “${name}” (${about}). Nothing written.`);
    return;
  }
  const path = await here.create({ name, ...settings, rules });
  const now = picked(session, path);
  const { currencyLocale, dateLocale } = settings;
  out(
    json
      ? asJson({ path, rules, currencyLocale, dateLocale, ...(folder !== undefined && { savedTo: folder }) })
      : [
          `Created the budget “${name}” at ${path} (${about}). ${now}`,
          ...(folder === undefined ? [] : [savedToWords(folder)]),
        ].join('\n'),
  );
}

/** Each by its name. */
export const OWN: Readonly<Record<string, (session: Session) => Promise<void> | void>> = {
  setup,
  'sign-in': async (session) => void (await signIn(session)),
  'sign-out'({ state }) {
    createNodeEnv({ state: resolve(state) }).dropbox.signOut();
    if (savedConnector(state) !== undefined) saveStorage(state, {});
  },
  skill: ({ out }) => out(skillText()),
  guide: ({ json, out }) => out(json ? asJson(guide()) : guide().summary),
  plugins({ state, json, out }) {
    const folder = pluginFolder(state);
    const files = pluginFiles(folder);
    out(
      json
        ? asJson({ folder, files, guide: pluginGuide() })
        : `${pluginGuide()}\n\nThe plugins folder: ${folder}\n${files.length ? `In it: ${files.join(', ')}` : 'It has none yet.'}`,
    );
  },
  import: importBudget,
  budgets,
  use,
  'create-budget': createBudget,
};
