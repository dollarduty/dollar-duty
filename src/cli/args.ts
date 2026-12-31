// The words typed after `duty`: which are options and which are not, and each command's inputs taken from them.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { Command, Input } from '../engine/agent';

export type Options = Record<string, string | boolean>;

interface ParsedArgs {
  positionals: string[];
  options: Options;
}

/** The options of the command line itself and its own commands (own.ts). */
const OWN_FLAGS = ['json', 'dry-run', 'help', 'ynab', 'token-clipboard', 'paste', 'start'];
const OWN_VALUES = [
  'state',
  'folder',
  'connector',
  'budget',
  'expect',
  'app-key',
  'finish',
  'currency',
  'token-file',
  'plan',
  'name',
  'rules',
  'types',
];

function optionsOf(commands: readonly Command[]): { flags: Set<string>; values: Set<string> } {
  const flags = new Set(OWN_FLAGS);
  const values = new Set(OWN_VALUES);
  for (const input of commands.flatMap((c) => Object.values(c.inputs))) {
    if (input.from === 'option' || input.from === 'option-json') values.add(input.option);
    if (input.from === 'flag') for (const name of [input.on, ...(input.off ? [input.off] : [])]) flags.add(name);
  }
  return { flags, values };
}

/** Whether `command` uses an option as a value that another uses as a flag, or the other way round: the words couldn't be told apart. */
export function clashingOption(command: Command, others: readonly Command[]): string | undefined {
  const mine = optionsOf([command]);
  const theirs = optionsOf(others);
  return (
    [...mine.flags].find((f) => theirs.values.has(f) || mine.values.has(f)) ??
    [...mine.values].find((v) => theirs.flags.has(v))
  );
}

export function parseArgs(args: string[], commands: readonly Command[]): ParsedArgs {
  const { flags, values } = optionsOf(commands);
  const options: Options = {};
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') continue;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const rawName = eq >= 0 ? a.slice(2, eq) : a.slice(2);
      const name = rawName.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).replace(/_/g, '-');
      if (flags.has(name)) {
        options[name] = eq >= 0 ? !['false', '0', 'no'].includes(a.slice(eq + 1).toLowerCase()) : true;
        continue;
      }
      if (!values.has(name)) throw new Error(`Unknown option: --${rawName}`);
      let value: string;
      // `setup --folder` and `setup --connector` may stand alone, to find it; which command it is, is known only at the end.
      if (
        (name === 'folder' || name === 'connector') &&
        eq < 0 &&
        (i + 1 >= args.length || args[i + 1].startsWith('--'))
      ) {
        options[name] = true;
        continue;
      }
      if (eq >= 0) value = a.slice(eq + 1);
      else {
        if (i + 1 >= args.length) throw new Error(`Option --${rawName} needs a value.`);
        value = args[++i];
      }
      // An empty folder would mean the one the command is run in.
      if ((name === 'folder' || name === 'connector') && !value) throw new Error(`Option --${rawName} needs a value.`);
      options[name] = value;
      continue;
    }
    positionals.push(a);
  }
  if (options.folder === true && positionals[0] !== 'setup') throw new Error('Option --folder needs a value.');
  if (options.connector !== undefined && positionals[0] !== 'setup')
    throw new Error('Option --connector goes with setup.');
  return { positionals, options };
}

export function required(value: string | undefined, what: string): string {
  if (value === undefined || value === '') throw new Error(`Missing ${what}.`);
  return value;
}

const readJson = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${what}: ${e instanceof Error ? e.message : String(e)}`);
  }
};

/** What `command` is given: its inputs, each found where it says. Throws, naming it, when one it needs is missing. */
export async function inputsOf(
  command: Command,
  rest: readonly string[],
  options: Options,
  readStdin: () => Promise<string>,
): Promise<Record<string, unknown>> {
  const left = [...rest];
  const text = (name: string) => (options[name] === undefined ? undefined : String(options[name]));
  const find = async (input: Input): Promise<unknown> => {
    switch (input.from) {
      case 'word':
        return left.shift();
      case 'words':
        return left.splice(0).join(' ').trim() || undefined;
      case 'list':
        return left.length ? left.splice(0) : undefined;
      case 'option':
        return text(input.option) ?? (input.orWord ? left.shift() : undefined);
      case 'option-json': {
        const given = text(input.option);
        return given === undefined ? undefined : readJson(given, `--${input.option} needs a JSON list`);
      }
      case 'flag':
        if (options[input.on] && input.off && options[input.off])
          throw new Error(`Give --${input.on} or --${input.off}, not both.`);
        return options[input.on] ? true : input.off && options[input.off] ? false : undefined;
      case 'json': {
        const path = left.shift();
        if (!path) return undefined;
        const held = readJson(
          path === '-' ? await readStdin() : readFileSync(resolve(path), 'utf8'),
          `${command.name} needs JSON`,
        );
        return Array.isArray(held) ? held : ((held as Record<string, unknown> | null)?.[input.key] ?? null);
      }
      case 'file': {
        const path = left.shift();
        return path && { name: basename(path), bytes: Array.from(readFileSync(resolve(path))) };
      }
    }
  };
  const given: Record<string, unknown> = {};
  for (const [name, input] of Object.entries(command.inputs)) {
    const value = await find(input);
    if (value !== undefined && value !== '') given[name] = value;
    else if (input.need) required(undefined, input.need);
    // An option given as "" is a value of its own: --memo "" clears the memo.
    else if (value === '') given[name] = value;
  }
  return given;
}
