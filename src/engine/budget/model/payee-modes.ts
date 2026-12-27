// How a payee's category is filled in, as new YNAB lets each payee choose: from the category last used (YNAB 4's only
// way, and every payee's until someone changes it), always one category, or never. YNAB 4 has no place for the choice and
// rewrites a payee's autofill category on every save, so the choice, and the category always used, are kept beside the
// budget (sync/entries-file.ts). They are laid over the payees as they are read; what is written to YNAB 4's files is the
// same whatever the choice, so YNAB 4 goes on filling in the category last used.
import type { Entries } from '../../sync';

/** A payee's choice other than the category last used, which has no entry. */
export type PayeeMode = { mode: 'fixed'; categoryId: string } | { mode: 'none' };

export type PayeeModes = Record<string, PayeeMode>;

/** The name of each choice; 'history' is the category last used. New YNAB's API calls them the same. */
export type Categorization = 'history' | PayeeMode['mode'];

/** The choices in effect, by payee id. A removed entry, or one this version can't read, is none. */
export function livePayeeModes(entries: Entries | undefined): PayeeModes {
  const live: PayeeModes = {};
  for (const [id, { value }] of Object.entries(entries ?? {})) {
    if (!value || typeof value !== 'object') continue;
    const { mode, categoryId } = value as Record<string, unknown>;
    if (mode === 'none') live[id] = { mode };
    else if (mode === 'fixed' && typeof categoryId === 'string' && categoryId) live[id] = { mode, categoryId };
  }
  return live;
}

/**
 * What a payee fills in: `learned` is the category last used, `usable` whether a category can be filled in now. One
 * always used that is hidden or deleted since gives way to the category last used until it can be again.
 */
export function payeeFill(
  mode: PayeeMode | undefined,
  learned: string | null,
  usable: (categoryId: string) => boolean,
): { categorization: Categorization; categoryId: string | null } {
  if (mode?.mode === 'none') return { categorization: 'none', categoryId: null };
  if (mode?.mode === 'fixed' && usable(mode.categoryId))
    return { categorization: 'fixed', categoryId: mode.categoryId };
  return { categorization: 'history', categoryId: learned };
}

/** What both views call the choices. */
export const PAYEE_MODE_WORDS = {
  title: 'Fill in category',
  history: 'Last used',
  fixed: 'Always the same',
  none: 'Never',
} as const satisfies Record<Categorization | 'title', string>;
