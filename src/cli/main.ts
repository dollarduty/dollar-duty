// Dollar Duty on the command line: the composition root of the second host. It makes the budget from this Mac's Env
// through createNodeEnv (Dropbox, or a local folder: --folder, or the one setup remembered), opens one budget, runs one of engine/agent's commands or
// a plugin's, and prints its summary (or full JSON with --json). It holds no budget rules of its own.
// The budget is the one `use` (or create-budget) picked, the only one there is, or one named with --budget; a path
// (/YNAB/Name~1234.ynab4) as the first argument still works.
// Built into one file for people (npm run build:cli; on npm as dollar-duty, and at dollarduty.org/cli/duty.mjs); npm run duty in the repository.
import { ALL_COMMANDS, budgetVersion, requireVersion, usageOf } from '../engine/agent';
import { inputsOf, parseArgs } from './args';
import { budgetRoot } from './folder';
import { usage } from './help';
import {
  DEFAULT_STATE,
  type Host,
  hostFor,
  isBudgetPath,
  type NodeFetch,
  openBudget,
  type Place,
  savedFolder,
  savedToWords,
  whichBudget,
} from './host';
import { OWN, type Session } from './own';
import { withPlugins } from './plugins';
import { needsProxyRestart, restartWithProxy } from './proxy';
import { readsOf, runReads } from './read-many';

export { DEFAULT_STATE };

export interface StatusOptions extends Place {
  /** The budget's path in the storage, e.g. /YNAB/Budget~1234.ynab4. */
  budget: string;
  /** Only this category's line, by name. */
  category?: string;
}

/** The current month's amount available for each category (the budget tab's categories), one line each. */
export async function status(
  { budget, category, state = DEFAULT_STATE, folder, fetch }: StatusOptions,
  host: Host = hostFor({ state, folder, fetch }),
): Promise<string[]> {
  const view = (await openBudget(budget, host, folder)).budget.view();
  const month = view.months.find((m) => m.month === view.today.slice(0, 7));
  if (!month) throw new Error(`${budget} has no month ${view.today.slice(0, 7)}`);
  return view.categories
    .filter((c) => c.group !== 'Income' && (category === undefined || c.name === category))
    .map((c) => `${c.name}\t${view.currency.format(month.categories[c.id]?.[2] ?? 0)}`);
}

export interface CliDeps {
  out?: (text: string) => void;
  readStdin?: () => Promise<string>;
  fetch?: NodeFetch;
  /** This computer's clipboard, for tests. */
  clipboard?: () => string;
  /** Where an assistant's connector is looked for, for tests. */
  connectorAt?: string;
  /** What went wrong beside the command itself, such as a plugin that couldn’t be loaded. */
  warn?: (text: string) => void;
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

/** The value of --state among the words typed: the plugins are beside it, and the rest can be read only with theirs. */
function stateIn(args: readonly string[]): string {
  const at = args.findIndex((a) => a === '--state' || a.startsWith('--state='));
  if (at < 0) return DEFAULT_STATE;
  return args[at].startsWith('--state=') ? args[at].slice('--state='.length) : (args[at + 1] ?? DEFAULT_STATE);
}

export async function runCli(args: string[], deps: CliDeps = {}): Promise<void> {
  const out = deps.out ?? ((text: string) => console.log(text));
  const readStdin = deps.readStdin ?? readStdinText;
  const state = stateIn(args);
  const { commands, problems } = await withPlugins(
    ALL_COMMANDS,
    [...Object.keys(OWN), 'status', 'read', 'help'],
    state,
  );
  for (const problem of problems) (deps.warn ?? console.error)(problem);
  const { positionals, options } = parseArgs(args, commands);
  const [name, ...rest] = positionals;
  const json = Boolean(options.json);
  const dryRun = Boolean(options['dry-run']);
  if (!name || name === 'help' || options.help) {
    out(
      json
        ? JSON.stringify(
            commands.map(({ run: _, ...c }) => ({ ...c, usage: usageOf(c as (typeof commands)[number]) })),
            null,
            2,
          )
        : usage(commands),
    );
    return;
  }
  // Where the budgets are: the folder this command names, else the one setup remembered, else Dropbox.
  const given = typeof options.folder === 'string' ? budgetRoot(options.folder) : undefined;
  const folder = given?.folder ?? savedFolder(state);
  // Setup says it among its own lines; here it stays out of --json's output.
  if (given?.note && name !== 'setup') (deps.warn ?? console.error)(given.note);
  if (Object.hasOwn(OWN, name)) {
    const session: Session = {
      command: name,
      rest,
      options,
      state,
      folder,
      note: given?.note,
      fetch: deps.fetch,
      json,
      dryRun,
      out,
      readStdin,
      clipboard: deps.clipboard,
      connectorAt: deps.connectorAt,
    };
    await OWN[name](session);
    return;
  }
  if (name === 'read') {
    const reads = await readsOf(rest, commands, readStdin);
    const host = hostFor({ state, folder, fetch: deps.fetch });
    const named = options.budget === undefined ? undefined : String(options.budget);
    const ctx = await openBudget(await whichBudget(host.budgets, named, state, folder), host, folder);
    const results = await runReads(ctx, reads);
    const version = budgetVersion(ctx);
    out(
      json
        ? JSON.stringify({ results, version }, null, 2)
        : [
            ...results.map((r) => `== ${r.command}\n${'error' in r ? `Failed: ${r.error}` : r.summary}\n`),
            `Version: ${version}`,
          ].join('\n'),
    );
    const failed = results.filter((r) => 'error' in r).length;
    if (failed) throw new Error(`${failed} of ${results.length} reads failed.`);
    return;
  }
  const command = commands.find((c) => c.name === name);
  if (!command && name !== 'status') {
    out(usage(commands));
    throw new Error(`Unknown command: ${name}`);
  }
  const named =
    options.budget !== undefined ? String(options.budget) : isBudgetPath(rest[0] ?? '') ? rest.shift() : undefined;
  // Before the host, which starts to sync: a command that is missing something needs no sign-in to say so.
  const input = command ? await inputsOf(command, rest, options, readStdin) : {};
  // One host for the whole command: two would each take the sync's lock.
  const host = hostFor({ state, folder, fetch: deps.fetch });
  const budget = await whichBudget(host.budgets, named, state, folder);
  if (!command) {
    const lines = await status({ budget, category: rest.join(' ') || undefined, state, folder }, host);
    out(json ? JSON.stringify(lines, null, 2) : lines.join('\n'));
    return;
  }
  const ctx = await openBudget(budget, host, folder);
  // A write given --expect refuses when another device changed the budget since that version was read.
  if (options.expect !== undefined && command.writes) requireVersion(ctx, String(options.expect));
  const result = await command.run(ctx, command.writes ? { ...input, dryRun } : input);
  // Every result carries the budget's version after the command.
  const version = budgetVersion(ctx);
  // A write that changed the budget has an undo batch.
  const savedTo = command.writes && !dryRun && 'batch' in result ? folder : undefined;
  out(
    json
      ? JSON.stringify({ ...result, ...(savedTo && { savedTo }), version }, null, 2)
      : [result.summary, ...(savedTo ? [savedToWords(savedTo)] : []), `Version: ${version}`].join('\n'),
  );
}

if (!process.env.VITEST) {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  // Only the built file: run from the repository, the words node was started with are vite-node's.
  if (!import.meta.env.DEV && needsProxyRestart()) restartWithProxy();
  else
    runCli(args).catch((e: unknown) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exitCode = 1;
    });
}
