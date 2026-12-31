// The budget folder on this disk that `--folder` means: the one given, or the one the Dropbox desktop app says it syncs.
// A budget is at <folder>/YNAB/Name~1234.ynab4, so the folder is the one that contains YNAB/.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { RUN } from './setup';

export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A YNAB folder beside which the budgets are looked for, rather than in. */
const isYnabFolder = (path: string) => basename(path).toLowerCase() === 'ynab' && isFolder(join(dirname(path), 'YNAB'));

/**
 * The folder meant by the one given: itself, or the one that contains YNAB/ when what was given is the YNAB folder or a
 * budget in it, which `note` then says. A folder that is not there is refused, never made.
 */
export function budgetRoot(given: string): { folder: string; note?: string } {
  const path = resolve(given);
  if (!isFolder(path)) throw new Error(`There is no folder at ${path}.`);
  if (isFolder(join(path, 'YNAB'))) return { folder: path };
  const isBudget = /\.ynab4$/i.test(path);
  const ynab = isBudget ? dirname(path) : path;
  if (isYnabFolder(ynab)) {
    const folder = dirname(ynab);
    return { folder, note: `Using ${folder}, the folder that contains YNAB/, rather than ${path}.` };
  }
  if (isBudget)
    throw new Error(
      `${path} is a budget outside a YNAB folder. Budgets are looked for in <folder>/YNAB/: move it into one, and give the folder that contains YNAB/.`,
    );
  return { folder: path };
}

/** The accounts' folders in one of the Dropbox app's info.json files, the personal one first; none when it can't be read. */
function accountsIn(file: string): { account: string; folder: string }[] {
  let info: Record<string, { path?: unknown } | undefined>;
  try {
    info = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  return ['personal', 'business'].flatMap((account) => {
    const path = info?.[account]?.path;
    return typeof path === 'string' && path && isFolder(path) ? [{ account, folder: resolve(path) }] : [];
  });
}

/**
 * The Dropbox folder on this computer, as the Dropbox desktop app reports it in its info.json
 * (https://help.dropbox.com/installs/locate-dropbox-folder): the account with a YNAB folder, else the first one.
 */
export function dropboxFolder(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
): { account: string; folder: string } {
  const files =
    platform === 'win32'
      ? [env.APPDATA, env.LOCALAPPDATA].flatMap((dir) => (dir ? [join(dir, 'Dropbox', 'info.json')] : []))
      : [join(home, '.dropbox', 'info.json')];
  const found = files.flatMap(accountsIn);
  const best = found.find((f) => isFolder(join(f.folder, 'YNAB'))) ?? found[0];
  if (!best)
    throw new Error(
      `No Dropbox folder found: the Dropbox desktop app reports none on this computer. Give the folder that contains YNAB/: ${RUN} setup --folder <dir>`,
    );
  return best;
}
