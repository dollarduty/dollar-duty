// What a command is: its name, what it is for, the inputs it takes and the function that does it. The command line, its
// help, plans (apply.ts) and plugins (plugin.ts) all read these, so a new command is one entry in commands.ts.
import type { AgentContext } from './types';

/**
 * One input: where the command line finds it, how help shows it, and what it is called when it is missing (`need`; one
 * without it may be left out).
 */
export type Input = {
  shown: string;
  need?: string;
} & (
  | /** `word`: the next word; `words`: all that are left, as one text; `list`: all that are left, each its own. */
  { from: 'word' | 'words' | 'list' }
  /** `--option value`. With `orWord`, the next word does when the option isn't given. */
  | { from: 'option'; option: string; orWord?: true }
  /** `--option` with JSON as its value. */
  | { from: 'option-json'; option: string }
  /** `--on`, and `--off` for false when there is one. */
  | { from: 'flag'; on: string; off?: string }
  /** The next word names a JSON file, or is - for stdin: a list, or an object that holds the list as `key`. */
  | { from: 'json'; key: string }
  /** The next word names a file, given as its name and bytes. */
  | { from: 'file' }
);

export const word = (shown: string, need: string): Input => ({ from: 'word', shown: `<${shown}>`, need });
export const words = (shown: string, need: string): Input => ({ from: 'words', shown: `<${shown}>`, need });
export const list = (shown: string, need: string): Input => ({ from: 'list', shown: `<${shown}...>`, need });
export const file = (shown: string, need: string): Input => ({ from: 'file', shown: `<${shown}>`, need });
export const json = (key: string, shown: string, need: string): Input => ({
  from: 'json',
  key,
  shown: `<${shown}>`,
  need,
});
export const option = (name: string, value: string): Input => ({
  from: 'option',
  option: name,
  shown: `--${name} ${value}`,
});
export const needed = (name: string, value: string): Input => ({ ...option(name, value), need: `--${name}` });
export const flag = (on: string, off?: string): Input => ({
  from: 'flag',
  on,
  off,
  shown: off ? `--${on}|--${off}` : `--${on}`,
});

export type Section = 'read' | 'write' | 'reconcile' | 'reports' | 'plugins';

/** Every command gives a line or more for a person to read, and whatever else it found, as plain JSON values. */
export type Result = { summary: string };

export interface Command {
  name: string;
  /** What it does, in a line. */
  about: string;
  section: Section;
  /** It changes the budget: it takes --dry-run and --expect, and can be undone. */
  writes: boolean;
  /** It can be a step of a plan. */
  inPlans: boolean;
  inputs: Readonly<Record<string, Input>>;
  /** Each command checks its own values, so `input` is whatever the caller had. */
  run(ctx: AgentContext, input: Record<string, unknown>): Result | Promise<Result>;
}

type Run<T> = (ctx: AgentContext, input: T) => Result | Promise<Result>;
/** The inputs of a function that takes `T`: a name it doesn't take is a type error. */
type InputsOf<T> = { readonly [K in Exclude<keyof T, 'dryRun'>]?: Input };

const made =
  (section: Section, writes: boolean, inPlans: boolean) =>
  <T extends object>(name: string, about: string, inputs: InputsOf<T>, run: Run<T>): Command => ({
    name,
    about,
    section,
    writes,
    inPlans,
    inputs: inputs as Record<string, Input>,
    run: run as Run<Record<string, unknown>> as Command['run'],
  });

export const reads = made('read', false, false);
export const reports = made('reports', false, false);
/** A change that a plan can hold too. */
export const writes = made('write', true, true);
/** A change made only on its own. */
export const writesAlone = made('write', true, false);
export const reconciles = made('reconcile', true, false);
export const compares = made('reconcile', false, false);

/** `name`, its inputs and which may be left out, as help shows them: "assign <YYYY-MM> <category> <amount>". */
export function usageOf(c: Command): string {
  return [c.name, ...Object.values(c.inputs).map((i) => (i.need ? i.shown : `[${i.shown}]`))].join(' ');
}
