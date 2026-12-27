import { toBudgetWord } from './money-words';
import type { Rules } from '../core/math';

// What both views ask before a category or a group is deleted, and the way out they offer: hiding it, which loses nothing.
const HIDE = 'Hide it instead to keep them.';

/** `hideable` is false for one already hidden. */
export const deleteCategoryWords = (name: string, hideable = true): string =>
  `Permanently delete “${name}”? What is budgeted in it is lost, and its transactions become uncategorized. This can’t be undone.${hideable ? ` ${HIDE}` : ''}`;

export const deleteGroupWords = (name: string): string =>
  `Permanently delete “${name}” and all of its categories? What is budgeted in them is lost, and their transactions become uncategorized. This can’t be undone. ${HIDE}`;

export const HIDE_CATEGORY = 'Hide Category';
export const HIDE_GROUP = 'Hide Group';

/** Asked before hiding what still holds money (engine/edit/hide.ts): `money` is what can go back to be budgeted. */
export const hideMoneyWords = (name: string, money: string, rules: Rules | undefined) => {
  return {
    message: `“${name}” still holds ${money}. Move it to ${toBudgetWord(rules, false)} first, or leave it in there, out of sight?`,
    move: 'Move Money and Hide',
    keep: 'Just Hide',
  };
};
