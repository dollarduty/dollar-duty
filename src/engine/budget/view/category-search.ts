// The budget's search, as the register's: the comma-separated terms of the search box, each a find in a category's or its
// master category's name, or a "Category:" pick ("Category: Giving: Tithing" for one category, "Category: Giving" for a
// master category and all its categories). A category is listed when every term matches it; a master category is listed
// when any of its categories is. The budget's field has no drop-down: the list under it is the result, filtered as it is typed.
// The same matching and words serve the desktop Budget page and the phone's Budget tab.
const PICK = 'category:';
const lower = (s: string) => s.toLocaleLowerCase();
const has = (hay: string, needle: string) => lower(hay).includes(lower(needle));

/** The search's terms: the parts between its commas, trimmed, none empty. */
export function searchTerms(search: string): string[] {
  return search
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Whether one term finds a category, given its master category's name and its own. */
function termMatches(term: string, master: string, name: string): boolean {
  const pick = lower(term).startsWith(PICK);
  const value = pick ? term.slice(PICK.length).trim() : term;
  if (!value) return true;
  if (!pick) return has(master, value) || has(name, value);
  const parts = value.split(':').map((p) => p.trim());
  if (parts.length >= 2) return has(master, parts[0]) && has(name, parts.slice(1).join(':'));
  return has(master, parts[0]) || has(name, parts[0]);
}

/** Whether a category, under its master category, is listed by the search (every term finds it). */
export function categoryMatches(search: string, master: string, name: string): boolean {
  return searchTerms(search).every((t) => termMatches(t, master, name));
}

/**
 * A name cut where the search's plain terms find it, so a row can light what matched: [text, matched] pieces in order.
 * "Category:" picks light nothing (they name a category, not a piece of one). Matching ignores case, as the search does.
 */
export function matchPieces(search: string, name: string): [string, boolean][] {
  const finds = searchTerms(search).filter((t) => !lower(t).startsWith(PICK));
  const lit = new Array<boolean>(name.length).fill(false);
  const hay = lower(name);
  // A letter whose lower case is longer (İ) would shift every place after it: light nothing rather than the wrong letters.
  if (hay.length !== name.length) return [[name, false]];
  for (const f of finds) {
    const needle = lower(f);
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length))
      lit.fill(true, at, at + needle.length);
  }
  const pieces: [string, boolean][] = [];
  for (let i = 0; i < name.length; i++) {
    const last = pieces.at(-1);
    if (last && last[1] === lit[i]) last[0] += name[i];
    else pieces.push([name[i], lit[i]]);
  }
  return pieces;
}

/** What the page says of a cut-down list: the line under it, the empty list's reason, and its one way back. */
export type NarrowedWords = {
  /** Under a list with rows: how many show and why. */
  hint: string;
  /** Read out as the list changes (a status region): the count alone. */
  say: string;
  /** The way back: it clears only what is narrowing the list. */
  clear: string;
  /** With nothing listed: why. */
  why: string;
};

const counted = (n: number) => `${n} ${n === 1 ? 'category' : 'categories'}`;

/** The words for a list a search, a filter or both cut down, `listed` the categories left. */
export function narrowedWords(
  listed: number,
  search: string,
  filter?: { label: string; detail: string },
): NarrowedWords {
  const q = search.trim();
  const matching = q ? ` matching “${q}”` : '';
  const inFilter = filter ? ` in ${filter.label}` : '';
  const what =
    q && filter ? 'The search and filter only choose' : q ? 'The search only chooses' : 'The filter only chooses';
  return {
    hint: `Showing ${counted(listed)}${matching}${inFilter}.`,
    say: listed ? `${counted(listed)}${matching}${inFilter}` : 'No categories match',
    clear: q && filter ? 'Clear search and filter' : q ? 'Clear search' : 'Show all categories',
    why: `${q ? `Nothing in the budget matches “${q}”` : 'Nothing matches'}${filter ? `${q ? ', and' : ''} the filter “${filter.label}” (${filter.detail})` : ''}. ${what} which categories are listed; no figure changes.`,
  };
}

/**
 * What Escape does in a search field, one step at a time: shut the drop-down if one shows, else clear what is typed,
 * else fold the field away (where it folds), else nothing. Each press undoes the least, so one press never loses both
 * what was typed and the field.
 */
export function escapeStep(listShown: boolean, query: string, folds: boolean): 'close-list' | 'clear' | 'fold' | null {
  if (listShown) return 'close-list';
  if (query !== '') return 'clear';
  return folds ? 'fold' : null;
}
