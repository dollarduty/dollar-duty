import type { Account } from '../../engine/budget/model';

/** The accounts a transaction or schedule can move to, as a menu's items: every open one but `exclude`, by name. */
export const moveTargets = (accounts: Account[], exclude: string | null) =>
  accounts
    .filter((a) => a.id !== exclude)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((a) => ({ name: a.id, text: a.name }));
