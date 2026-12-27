// Plugins: commands someone else wrote, as a plain object (plugin-guide.ts tells how). A plugin sees the budget as the ledger and as
// the commands' own results, and changes it only through the commands, so whatever it does is checked, backed up, written
// as YNAB 4 can read it and undone as one. It never sees a file of the budget or a record in YNAB 4's shape.
import type { Ledger } from '../budget/view';
import { ALL_COMMANDS } from './apply';
import type { Command, Input, Result } from './command';
import type { AgentContext } from './types';
import { requireView } from './util';
import { writeGroup } from './write-group';

/** The version of what a plugin is given. It goes up only when something a plugin could use is taken away or changed. */
export const PLUGIN_API = 1;

export interface Plugin {
  api: typeof PLUGIN_API;
  name: string;
  commands: PluginCommand[];
}

export interface PluginCommand {
  /** What the person types: small letters, digits and hyphens. */
  name: string;
  /** What it does, in a line, for help. */
  about: string;
  /** Its inputs by name, each saying where the command line finds it; what `run` is given has the same names. */
  inputs?: Record<string, Input>;
  /** It changes the budget. Without this, `budget.run` refuses every command that writes. */
  writes?: boolean;
  /** Gives at least a `summary` for a person to read; anything else must be plain JSON values. */
  run(budget: PluginBudget, input: Record<string, unknown>): Result | Promise<Result>;
}

export interface PluginBudget {
  /** The day it is for the person, yyyy-mm-dd. */
  readonly today: string;
  /** Every account, category, payee, transaction and schedule, as they are now, this command's own changes included. */
  readonly ledger: Ledger;
  /** An amount as the budget writes money. */
  money(amount: number): string;
  /**
   * Runs a command by name, with the fields its plan step has (see the guide), and gives what it gives with --json. All
   * the changes one plugin command makes are one backup, one sync and one undo, and none is made when it fails or on --dry-run.
   */
  run(command: string, input?: Record<string, unknown>): Promise<Result & Record<string, unknown>>;
}

/** What a plugin may run: all that reads, and the changes that can be made together. */
const open: ReadonlyMap<string, Command> = new Map(
  ALL_COMMANDS.filter((c) => !c.writes || c.inPlans).map((c) => [c.name, c]),
);

function budgetFor(ctx: AgentContext, command: PluginCommand): PluginBudget {
  const { today, currency } = requireView(ctx);
  return {
    today,
    get ledger() {
      return ctx.budget.ledger();
    },
    money: (amount) => currency.format(amount),
    async run(name, input = {}) {
      const found = open.get(name);
      if (!found) throw new Error(`A plugin can’t run “${name}”. It can run: ${[...open.keys()].join(', ')}.`);
      if (found.writes && !command.writes)
        throw new Error(
          `“${command.name}” would change the budget with “${name}”, but doesn’t say it writes (writes: true).`,
        );
      return (await found.run(ctx, input)) as Result & Record<string, unknown>;
    },
  };
}

function toCommand(command: PluginCommand): Command {
  const { name, about, inputs = {}, writes = false } = command;
  return {
    name,
    about,
    section: 'plugins',
    writes,
    inPlans: false,
    inputs,
    async run(ctx, { dryRun, ...input }) {
      if (!writes) return command.run(budgetFor(ctx, command), input);
      const { value, steps, ...report } = await writeGroup(
        ctx,
        {
          command: name,
          dryRun: Boolean(dryRun),
          summary: (made) => `${name}: ${made.length} change${made.length === 1 ? '' : 's'}`,
        },
        (group) => Promise.resolve(command.run(budgetFor(group, command), input)),
      );
      const said = dryRun
        ? `Dry run, nothing written.\n${value.summary}`
        : [value.summary, ...(report.backupNote ? [report.backupNote] : [])].join('\n');
      return { ...value, summary: said, dryRun: Boolean(dryRun), changed: steps.length > 0, ...report };
    },
  };
}

const FROM: readonly Input['from'][] = ['word', 'words', 'list', 'option', 'option-json', 'flag', 'json', 'file'];

/** Why `given` is no plugin, in words for whoever wrote it; null when it is one. */
function problemWith(given: unknown): string | null {
  const p = given as Partial<Plugin> | null | undefined;
  if (!p || typeof p !== 'object') return 'its default export is not an object';
  if (p.api !== PLUGIN_API)
    return `it is written for version ${String(p.api)} of the plugin API, and this is version ${PLUGIN_API}`;
  if (typeof p.name !== 'string' || !p.name) return 'it has no name';
  if (!Array.isArray(p.commands) || !p.commands.length) return 'it has no commands';
  for (const c of p.commands as Partial<PluginCommand>[]) {
    if (typeof c?.name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(c.name))
      return `a command’s name must be small letters, digits and hyphens: ${String(c?.name)}`;
    if (typeof c.about !== 'string') return `“${c.name}” has no about`;
    if (typeof c.run !== 'function') return `“${c.name}” has no run`;
    for (const [name, i] of Object.entries(c.inputs ?? {}))
      if (!FROM.includes(i?.from) || typeof i.shown !== 'string')
        return `“${c.name}”: its input “${name}” needs from (${FROM.join(', ')}) and shown`;
  }
  return null;
}

/** A plugin's commands, ready to run. Throws, saying why, when `given` isn't a plugin. */
export function pluginCommands(given: unknown): Command[] {
  const problem = problemWith(given);
  if (problem) throw new Error(problem);
  return (given as Plugin).commands.map(toCommand);
}
