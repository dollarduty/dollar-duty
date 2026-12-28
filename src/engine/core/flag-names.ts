// What a person calls each flag, one name a colour, as new YNAB's custom flags. YNAB 4 has no place for a name and keeps
// showing the colour, so the names are kept beside the budget (sync/entries-file.ts), by colour. A transaction holds only
// its colour: renaming a flag renames it everywhere at once.
import { FLAGS } from './schema';

export type Flag = (typeof FLAGS)[number];
export type FlagNames = Partial<Record<Flag, string>>;

/** The longest name kept: a menu's row, or a phone's. */
export const FLAG_NAME_MAX = 40;

const tidy = (name: unknown): string =>
  typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, FLAG_NAME_MAX).trim() : '';

/** `names` by colour as they are kept: tidied, without the blank ones and those that only say the colour. */
export function flagNames(names: Record<string, unknown>): FlagNames {
  return Object.fromEntries(
    FLAGS.flatMap((f) => {
      const name = tidy(names[f]);
      return name && name.toLowerCase() !== f.toLowerCase() ? [[f, name]] : [];
    }),
  );
}

/** The names in effect. A removed entry, or one this version can't read, leaves its colour's own name. */
export const liveFlagNames = (entries: Record<string, { value: unknown }> | undefined): FlagNames =>
  flagNames(Object.fromEntries(Object.entries(entries ?? {}).map(([f, e]) => [f, e.value])));

/** What changed from `was` to `now`, to write: null for a name taken away. */
export function flagNameChanges(was: FlagNames, now: Record<string, unknown>): Record<string, string | null> {
  const names = flagNames(now);
  return Object.fromEntries(
    FLAGS.filter((f) => (names[f] ?? null) !== (was[f] ?? null)).map((f) => [f, names[f] ?? null]),
  );
}

const nameOf = (flag: string, names: FlagNames): string | undefined => names[flag as Flag];

/** A flag in a list of them: its name, else its colour. */
export const flagLabel = (flag: string, names: FlagNames): string => nameOf(flag, names) ?? flag;

/** A flag by itself, for a tooltip or a screen reader: "Groceries (Red flag)", "Red flag", "No flag". */
export function flagWords(flag: string | null | undefined, names: FlagNames): string {
  if (!flag) return 'No flag';
  const name = nameOf(flag, names);
  return name ? `${name} (${flag} flag)` : `${flag} flag`;
}

/** The flags a search's "Flag: …" means: the colour itself, else every flag of that name (two may share one). */
export function flagsCalled(text: string, names: FlagNames): Flag[] {
  const said = tidy(text).toLowerCase();
  const colour = FLAGS.filter((f) => f.toLowerCase() === said);
  return colour.length ? colour : FLAGS.filter((f) => names[f]?.toLowerCase() === said);
}
