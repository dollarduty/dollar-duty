// `duty read "accounts" "budget 2026-12"`: several reads in one run. Opening the budget and syncing it is most of what a
// command takes, so they share one, and all see the budget at the same version.
import type { AgentContext, Command } from '../engine/agent';
import { inputsOf, parseArgs, required } from './args';

/** One of the reads, ready to run. */
export interface Read {
  /** As it was typed. */
  line: string;
  command: Command;
  input: Record<string, unknown>;
}

/** A command's words, as a shell splits them: quotes, of either kind, keep a name with spaces together. */
export function wordsOf(line: string): string[] {
  const words: string[] = [];
  let word: string | undefined;
  let quote = '';
  for (const c of line) {
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (/\s/.test(c)) {
      if (word !== undefined) words.push(word);
      word = undefined;
    } else word = (word ?? '') + c;
  }
  if (quote)
    throw new Error(`A ${quote} is left open in: ${line}. Put a name that has one inside the other kind of quotes.`);
  if (word !== undefined) words.push(word);
  return words;
}

const optionNames = (command: Command) =>
  Object.values(command.inputs).flatMap((i) =>
    i.from === 'option' || i.from === 'option-json' ? [i.option] : i.from === 'flag' ? [i.on, i.off] : [],
  );

/** Every read asked for, checked before the budget is opened: a mistake in one is told before any is run. */
export async function readsOf(
  lines: readonly string[],
  commands: readonly Command[],
  readStdin: () => Promise<string>,
): Promise<Read[]> {
  required(lines[0], 'commands to read with, each in quotes: read "accounts" "budget 2026-12"');
  const reads: Read[] = [];
  for (const line of lines) {
    const { positionals, options } = parseArgs(wordsOf(line), commands);
    const [name, ...rest] = positionals;
    const command = commands.find((c) => c.name === name);
    if (!command) throw new Error(`read can’t run “${line}”: it takes the commands help lists that only read.`);
    if (command.writes)
      throw new Error(`read can’t run “${line}”: ${name} changes the budget. For several changes, use apply.`);
    const stray = Object.keys(options).find((o) => !optionNames(command).includes(o));
    if (stray)
      throw new Error(
        `${name} has no --${stray}. Options for the whole run, such as --json and --budget, go after the quotes.`,
      );
    reads.push({ line, command, input: await inputsOf(command, rest, options, readStdin) });
  }
  return reads;
}

/** Runs each in turn. One that fails says why in its place, and the others still answer. */
export async function runReads(ctx: AgentContext, reads: readonly Read[]) {
  const results: ({ command: string; summary: string } | { command: string; error: string })[] = [];
  for (const { line, command, input } of reads) {
    try {
      results.push({ ...(await command.run(ctx, input)), command: line });
    } catch (e) {
      results.push({ command: line, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
