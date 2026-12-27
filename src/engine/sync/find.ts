// Finding the budgets in the YNAB folder.

import { parseMeta } from './formats';
import { type BrowseIO, join } from './io';

const YNAB_FOLDER = '/YNAB';

const isBudgetFolder = (name: string) => name.toLowerCase().endsWith('.ynab4');

/** A budget's name from its folder: "Home~D293CE43.ynab4" is "Home". */
export const budgetName = (path: string) =>
  path
    .split('/')
    .at(-1)
    ?.replace(/~[0-9A-F]{8}\.ynab4$/i, '')
    .replace(/\.ynab4$/i, '') ?? '';

export interface Choice {
  path: string;
  name: string;
  kind: 'budget' | 'folder';
  /** When any device last synced to the budget (ISO 8601), if known. */
  edited: string | null;
}

/**
 * Without `path`: the budgets in the YNAB folder and in the folders directly inside it, by name, each
 * dated by its newest device file (every device rewrites its own when it syncs). With `path`: the
 * budgets and folders in that one folder, by name, for budgets kept elsewhere.
 */
export async function findBudgets(io: BrowseIO, path?: string): Promise<Choice[]> {
  const byName = (a: Choice, b: Choice) => a.name.localeCompare(b.name);
  if (path !== undefined) {
    return (await io.entries(path))
      .filter((e) => e.folder)
      .map(
        (e): Choice => ({
          path: join(path, e.name),
          name: isBudgetFolder(e.name) ? budgetName(e.name) : e.name,
          kind: isBudgetFolder(e.name) ? 'budget' : 'folder',
          edited: null,
        }),
      )
      .sort(byName);
  }
  const top = (await io.entries(YNAB_FOLDER)).filter((e) => e.folder).map((e) => join(YNAB_FOLDER, e.name));
  const nested = await Promise.all(
    top
      .filter((p) => !isBudgetFolder(p))
      .map((p) =>
        io.entries(p).then(
          (es) => es.filter((e) => e.folder).map((e) => join(p, e.name)),
          () => [] as string[],
        ),
      ),
  );
  const folders = [...top, ...nested.flat()].filter(isBudgetFolder);
  const budgets = await Promise.all(
    folders.map(
      async (p): Promise<Choice> => ({ path: p, name: budgetName(p), kind: 'budget', edited: await lastSynced(io, p) }),
    ),
  );
  return budgets.sort(byName);
}

async function lastSynced(io: BrowseIO, budgetPath: string): Promise<string | null> {
  try {
    const meta = parseMeta(await io.read(join(budgetPath, 'Budget.ymeta')));
    const devices = await io.entries(join(budgetPath, meta.relativeDataFolderName, 'devices'));
    return devices.reduce<string | null>(
      (latest, d) => (d.modified && (!latest || d.modified > latest) ? d.modified : latest),
      null,
    );
  } catch {
    return null;
  }
}
