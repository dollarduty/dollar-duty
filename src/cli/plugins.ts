// The plugins this person has: every .mjs file in the `plugins` folder beside the command line's own state
// (~/.dollar-duty/plugins). Each is code the person chose to put there, and runs with all their rights, like any program.
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Command, pluginCommands } from '../engine/agent';
import { clashingOption } from './args';

export const pluginFolder = (state: string) => join(dirname(resolve(state)), 'plugins');

/**
 * Loads a plugin's file. Run from the repository (npm run duty, the tests), Vite takes every import() for itself and
 * refuses files outside it, so there Node loads it with require; the built command line imports it.
 */
const load = async (file: string): Promise<{ default?: unknown }> =>
  import.meta.env.DEV ? createRequire(import.meta.url)(file) : import(/* @vite-ignore */ pathToFileURL(file).href);

/** The plugin files in `folder`, by name; none when there is no such folder. */
export const pluginFiles = (folder: string) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => f.endsWith('.mjs'))
        .sort()
    : [];

/** Every command there is with the plugins', and what kept a plugin from loading: one that is broken takes no other command with it. */
export async function withPlugins(
  commands: readonly Command[],
  own: readonly string[],
  state: string,
): Promise<{ commands: Command[]; problems: string[] }> {
  const all = [...commands];
  const problems: string[] = [];
  const folder = pluginFolder(state);
  for (const file of pluginFiles(folder)) {
    try {
      const { default: plugin } = await load(join(folder, file));
      const added = pluginCommands(plugin);
      for (const c of added) {
        if (
          own.includes(c.name) ||
          all.some((o) => o.name === c.name) ||
          added.some((o) => o !== c && o.name === c.name)
        )
          throw new Error(`there is already a command called “${c.name}”`);
        const option = clashingOption(c, [...all, ...added]);
        if (option) throw new Error(`“${c.name}” uses --${option} in another way than the other commands do`);
      }
      all.push(...added);
    } catch (e) {
      problems.push(`The plugin ${file} wasn’t loaded: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { commands: all, problems };
}
